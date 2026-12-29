import { CategoryId } from '../models/category.model';
import { ClassificationRuleRow } from '../../data-access/models/db-entities';
import { normalizeAddress } from '../../data-access/utils/dedup.util';
import { OtpExtractionResult, extractOtp } from './otp.engine';
import { ParsedTransaction, parseTransaction } from './transaction-parser.engine';

export interface ClassificationContext {
  blockedSenders?: ReadonlySet<string>;
  userRules?: readonly ClassificationRuleRow[];
  isSavedContact?: boolean;
}

export interface ClassificationResult {
  categoryId: CategoryId;
  source: 'rule' | 'user_rule' | 'default';
  score: number;
  matchedRuleId: string | null;
  otp: OtpExtractionResult | null;
  transaction: ParsedTransaction | null;
}

const MAX_USER_REGEX_LEN = 180;

const SPAM_PATTERNS =
  /\b(pre[- ]approved\s+loan|instant\s+loan|zero\s+docs|lottery|jackpot|won\s+a?\s*prize|claim\s+now|kyc\s+(?:expired|blocked|suspended)|account\s+will\s+be\s+blocked|bit\.ly\/|tinyurl\.com\/|earn\s+₹?\d+\s+daily|casino|betting|jackpot)\b/i;

const TRAVEL_PATTERNS =
  /\b(pnr|flight|boarding\s+pass|terminal\s+\d|web\s+check[- ]?in|irctc|train\s+\d+|coach\s+[a-z0-9]+|indigo|air\s+india|vistara|spicejet|akasa|cab\s+arriving|driver\s+details|hotel\s+booking)\b/i;

const BILL_PATTERNS =
  /\b(electricity\s+bill|water\s+bill|broadband\s+bill|gas\s+bill|credit\s+card\s+bill|bill\s+generated|bill\s+(?:is\s+)?due|payment\s+due|recharge\s+due|plan\s+expir|due\s+date|late\s+fee)\b/i;

const OFFER_PATTERNS =
  /\b(\d{1,2}%\s*off|flat\s+(?:₹|rs\.?)?\s*\d+\s*off|cashback|coupon|promo\s*code|use\s+code|voucher|bogo|buy\s+1\s+get\s+1)\b/i;

const PROMO_PATTERNS =
  /\b(sale\s+is\s+live|clearance\s+sale|mega\s+sale|festive\s+offer|shop\s+now|limited\s+period|exclusive\s+deal|hurry|last\s+day|upgrade\s+now|unsubscribe|reply\s+stop)\b/i;

const BUSINESS_PATTERNS =
  /\b(out\s+for\s+delivery|has\s+been\s+shipped|order\s*(?:#|id|no\.?)|dispatched|delivered\s+successfully|appointment\s+confirmed|service\s+request|ticket\s+#|invoice|tracking\s+id)\b/i;

const BANKING_ALERT_PATTERNS =
  /\b(beneficiary\s+added|statement\s+generated|e[- ]statement|pin\s+changed|card\s+blocked|limit\s+enhanced|mandate\s+created|standing\s+instruction|cheque\s+book|loan|emi\b|credit\s+card|debit\s+card|a\/c|account)\b/i;

// Indian TRAI DLT commercial sender headers: XX-YYYYYY-P (Promo), -S (Service), -T (Transactional), -G (Govt)
const DLT_PROMO_SENDER = /^[A-Z]{2}-[A-Z0-9]+-P$/i;
const DLT_SERVICE_SENDER = /^[A-Z]{2}-[A-Z0-9]+-(?:S|T|G)$/i;
const DLT_GENERIC_HEADER = /^[A-Z]{2}-[A-Z0-9]{3,}$/i;

/**
 * 100% offline rule-based SMS classifier supporting all 12 SmartSMS categories.
 * Priority: Blocked -> User-defined rules -> OTP -> Spam -> Travel -> Bills ->
 *           Transactions -> Banking -> Business -> Offers -> Promotions ->
 *           DLT commercial headers -> Personal (saved contact or 10-digit mobile) -> Unknown.
 */
export function classifySms(
  sender: string,
  body: string,
  context: ClassificationContext = {}
): ClassificationResult {
  const cleanSender = sender.trim();
  const cleanBody = body.trim();
  const normSender = normalizeAddress(cleanSender);

  // Extract structured OTP & Transaction offline regardless of winning bucket
  const otp = extractOtp(cleanBody);
  const transaction = parseTransaction(cleanSender, cleanBody);

  // 1. Blocked senders always go to Spam
  if (context.blockedSenders?.has(normSender)) {
    return {
      categoryId: 'spam',
      source: 'rule',
      score: 1,
      matchedRuleId: 'blocked_sender',
      otp,
      transaction,
    };
  }

  // 2. User-defined rules run in priority order (never shadowed by built-in rules)
  if (context.userRules && context.userRules.length > 0) {
    const enabled = [...context.userRules]
      .filter((r) => r.is_enabled === 1)
      .sort((a, b) => a.priority - b.priority);

    for (const rule of enabled) {
      if (matchesRule(rule, cleanSender, cleanBody)) {
        return {
          categoryId: rule.target_category_id as CategoryId,
          source: 'user_rule',
          score: 0.99,
          matchedRuleId: rule.id,
          otp,
          transaction,
        };
      }
    }
  }

  // 3. Saved contacts (real people) stay in Personal unless OTP/Spam override
  if (otp && !otp.isDeliveryPin) {
    return {
      categoryId: 'otp',
      source: 'rule',
      score: otp.confidence,
      matchedRuleId: 'builtin_otp',
      otp,
      transaction: null,
    };
  }

  if (SPAM_PATTERNS.test(cleanBody)) {
    return { categoryId: 'spam', source: 'rule', score: 0.92, matchedRuleId: 'builtin_spam', otp, transaction: null };
  }

  // Real people saved as contacts with numeric phone numbers stay in Personal unless OTP/Spam override
  if (context.isSavedContact && isPersonalPhoneNumber(cleanSender)) {
    return { categoryId: 'personal', source: 'rule', score: 0.92, matchedRuleId: 'builtin_contact', otp, transaction: null };
  }

  if (TRAVEL_PATTERNS.test(cleanBody) || /irctc|indigo|airindia|vistara/i.test(cleanSender)) {
    return { categoryId: 'travel', source: 'rule', score: 0.9, matchedRuleId: 'builtin_travel', otp, transaction };
  }

  // TRAI DLT Promotional suffix (-P) always routes to Promotions (even when mentioning loans/cards/Rs.)
  if (DLT_PROMO_SENDER.test(cleanSender)) {
    if (OFFER_PATTERNS.test(cleanBody)) {
      return { categoryId: 'offers', source: 'rule', score: 0.92, matchedRuleId: 'builtin_dlt_promo_offer', otp, transaction: null };
    }
    return { categoryId: 'promotions', source: 'rule', score: 0.92, matchedRuleId: 'builtin_dlt_promo', otp, transaction: null };
  }

  if (BILL_PATTERNS.test(cleanBody)) {
    return { categoryId: 'bills', source: 'rule', score: 0.88, matchedRuleId: 'builtin_bills', otp, transaction };
  }

  if (transaction && (transaction.txType === 'debit' || transaction.txType === 'credit' || transaction.txType === 'refund')) {
    return {
      categoryId: 'transactions',
      source: 'rule',
      score: transaction.confidence,
      matchedRuleId: 'builtin_transaction',
      otp,
      transaction,
    };
  }

  if (BANKING_ALERT_PATTERNS.test(cleanBody) || (transaction && transaction.txType === 'balance_info')) {
    return { categoryId: 'banking', source: 'rule', score: 0.86, matchedRuleId: 'builtin_banking', otp, transaction };
  }

  if (BUSINESS_PATTERNS.test(cleanBody) || otp?.isDeliveryPin) {
    return { categoryId: 'business', source: 'rule', score: 0.84, matchedRuleId: 'builtin_business', otp, transaction };
  }

  if (OFFER_PATTERNS.test(cleanBody)) {
    return { categoryId: 'offers', source: 'rule', score: 0.82, matchedRuleId: 'builtin_offers', otp, transaction: null };
  }

  if (PROMO_PATTERNS.test(cleanBody)) {
    return { categoryId: 'promotions', source: 'rule', score: 0.8, matchedRuleId: 'builtin_promo', otp, transaction: null };
  }

  // Remaining DLT commercial service/transactional/govt headers (-S, -T, -G or XX-HEADER) never belong in Personal
  if (DLT_SERVICE_SENDER.test(cleanSender) || DLT_GENERIC_HEADER.test(cleanSender)) {
    return { categoryId: 'business', source: 'rule', score: 0.72, matchedRuleId: 'builtin_dlt_service', otp, transaction };
  }

  if (context.isSavedContact) {
    return { categoryId: 'personal', source: 'rule', score: 0.9, matchedRuleId: 'builtin_contact', otp, transaction };
  }

  if (isPersonalPhoneNumber(cleanSender)) {
    return { categoryId: 'unknown', source: 'default', score: 0.5, matchedRuleId: null, otp, transaction };
  }

  return {
    categoryId: 'unknown',
    source: 'default',
    score: 0.3,
    matchedRuleId: null,
    otp,
    transaction,
  };
}

function matchesRule(rule: ClassificationRuleRow, sender: string, body: string): boolean {
  const haystack =
    rule.match_field === 'sender'
      ? sender
      : rule.match_field === 'body'
        ? body
        : `${sender}\n${body}`;

  const pattern = rule.pattern.trim();
  if (!pattern) return false;

  switch (rule.match_type) {
    case 'exact':
      return haystack.trim().toLowerCase() === pattern.toLowerCase();
    case 'contains':
      return haystack.toLowerCase().includes(pattern.toLowerCase());
    case 'prefix':
      return haystack.trim().toLowerCase().startsWith(pattern.toLowerCase());
    case 'regex':
      return safeRegexTest(pattern, haystack);
    default:
      return false;
  }
}

/**
 * Guards user-defined regex rules against oversized patterns or catastrophic syntax errors.
 */
export function safeRegexTest(pattern: string, input: string): boolean {
  if (pattern.length > MAX_USER_REGEX_LEN) return false;
  // Reject obvious nested-quantifier ReDoS patterns like (a+)+
  if (/\([^)]*[+*][^)]*\)[+*]/.test(pattern)) return false;
  try {
    return new RegExp(pattern, 'i').test(input.slice(0, 2000));
  } catch {
    return false;
  }
}

function isPersonalPhoneNumber(sender: string): boolean {
  const digits = sender.replace(/\D/g, '');
  return digits.length >= 10 && /^[+\d\s\-()]+$/.test(sender);
}
