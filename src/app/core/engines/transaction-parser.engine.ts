import { TxTypeDb } from '../../data-access/models/db-entities';

export interface ParsedTransaction {
  txType: TxTypeDb;
  amountMinor: number;
  currency: string;
  bankName: string | null;
  accountLast4: string | null;
  merchant: string | null;
  referenceNo: string | null;
  balanceMinor: number | null;
  confidence: number;
  isAmbiguous: boolean;
}

const BANK_PATTERNS: readonly { name: string; regex: RegExp }[] = [
  { name: 'HDFC Bank', regex: /\bhdfc(?:\s*bank)?\b|hdfcbk/i },
  { name: 'ICICI Bank', regex: /\bicici(?:\s*bank)?\b|icicib/i },
  { name: 'State Bank of India', regex: /\bsbi(?:\s*bank)?\b|sbiinb|sbiupi/i },
  { name: 'Axis Bank', regex: /\baxis(?:\s*bank)?\b|axisbk/i },
  { name: 'Kotak Mahindra Bank', regex: /\bkotak\b|kotakb/i },
  { name: 'Yes Bank', regex: /\byes\s*bank\b|yesbnk/i },
  { name: 'IndusInd Bank', regex: /\bindusind\b|indusb/i },
  { name: 'IDFC First Bank', regex: /\bidfc(?:\s*first)?\b|idfcfb/i },
  { name: 'Punjab National Bank', regex: /\bpnb\b|punjab\s+national/i },
  { name: 'Bank of Baroda', regex: /\bbob\b|bank\s+of\s+baroda|bobtx/i },
  { name: 'Federal Bank', regex: /\bfederal\s*bank\b|fedbnk/i },
  { name: 'Canara Bank', regex: /\bcanara\b|cnrbnk/i },
  { name: 'Union Bank', regex: /\bunion\s*bank\b|ubin/i },
  { name: 'Paytm Payments Bank', regex: /\bpaytm\b/i },
  { name: 'OneCard', regex: /\bonecard\b/i },
  { name: 'Amex', regex: /\bamex|american\s+express\b/i },
];

const PROMO_FINANCIAL_BAIT =
  /\b(pre[- ]approved|you\s+could\s+save|save\s+up\s+to|get\s+(?:up\s+to|flat)|win\s+|cashback\s+up\s+to|instant\s+loan|apply\s+now|zero\s+docs|eligibility|congratulations|discount\s+up\s+to)\b/i;

const DEBIT_REGEX = /\b(debited|spent|sent|paid|withdrawn|purchase(?:d)?\s+of|deducted|auto[- ]?debit(?:ed)?|charged|transaction\s+of|processed\s+(?:rs\.?|inr|₹))\b/i;
const CREDIT_REGEX = /\b(credited|received|deposited|salary\s+credited)\b/i;
const REFUND_REGEX = /\b(refund(?:ed)?|reversal|reversed)\b/i;
const BILL_DUE_REGEX = /\b(bill\s+(?:of|for|amount)|is\s+due|due\s+(?:on|date|in)|payment\s+due|min(?:imum)?\s+due|total\s+due)\b/i;
const BALANCE_INFO_REGEX = /\b(available\s+balance|avl\.?\s*bal|closing\s+balance)\b/i;

const AMOUNT_REGEX = /(?:(₹|rs\.?|inr|usd|\$|€|eur|£|gbp)\s*([\d,]+(?:\.\d{1,2})?))/i;
const BALANCE_REGEX =
  /(?:avl\.?\s*(?:bal(?:ance)?|lmt|limit)|available\s+(?:bal(?:ance)?|limit)|bal(?:ance)?)\s*(?:is|:)?\s*(?:₹|rs\.?|inr|usd|\$|€|£)?\s*([\d,]+(?:\.\d{1,2})?)/i;
const ACCOUNT_REGEX =
  /(?:a\/?c|acct|account|card)\s*(?:no\.?|ending|num(?:ber)?|\s)*\s*[:xX*-]*(\d{4})\b/i;
const REF_REGEX =
  /\b(?:upi\s*ref(?:\s*no\.?)?|utr(?:\s*no\.?)?|ref(?:\s*no\.?)?|txn(?:\s*id)?|transaction\s+id)\s*[:#-]?\s*([A-Z0-9]{8,22})\b/i;
const MERCHANT_PATTERNS: readonly RegExp[] = [
  /\b(?:to|at|towards|via\s+upi\s+to)\s+([A-Za-z0-9&.' -]{2,40}?)(?:\s+(?:on|via|ref|utr|avl|using|from|for|not\s+you)\b|[.,]|$)/i,
  /\bvpa\s+([a-zA-Z0-9._-]+@[a-zA-Z]+)/i,
  /\bfrom\s+([A-Za-z0-9&.' -]{2,35}?)(?:\s+(?:on|via|ref|utr|avl)\b|[.,]|$)/i,
];

/**
 * 100% offline financial SMS parser.
 * Outputs integer minor units (`amountMinor`) and explicit `isAmbiguous` flags.
 * Parsed results are heuristic and NEVER claimed to be verified by any bank.
 */
export function parseTransaction(sender: string, body: string): ParsedTransaction | null {
  const text = body.trim();
  if (!text) return null;

  // Reject OTP-only messages unless clearly also a real settled debit/credit alert
  if (/\b(is\s+your\s+otp|otp\s+(?:is|for)|verification\s+code|do\s+not\s+share)\b/i.test(text)) {
    return null;
  }

  const isPromoBait = PROMO_FINANCIAL_BAIT.test(text);
  const txType = detectTxType(text);
  if (txType === 'unknown') return null;

  // Promotional bait ("save Rs.5,000", "pre-approved loan Rs.5,00,000") must NOT be treated as transactions
  if (isPromoBait && txType !== 'refund' && !/\b(debited|credited|spent|a\/c)\b/i.test(text)) {
    return null;
  }

  const amtMatch = AMOUNT_REGEX.exec(text);
  if (!amtMatch) return null;

  const currency = normalizeCurrency(amtMatch[1]);
  const amountMinor = parseMinorUnits(amtMatch[2]);
  if (amountMinor === null || amountMinor <= 0) return null;

  const bankName = detectBankName(sender, text);
  const accountLast4 = ACCOUNT_REGEX.exec(text)?.[1] ?? null;
  const referenceNo = REF_REGEX.exec(text)?.[1] ?? null;
  const balanceMatch = BALANCE_REGEX.exec(text);
  const balanceMinor = balanceMatch ? parseMinorUnits(balanceMatch[1]) : null;
  const merchant = extractMerchant(text, bankName);

  // Score heuristic confidence conservatively
  let confidence = 0.55;
  if (bankName) confidence += 0.15;
  if (accountLast4) confidence += 0.12;
  if (referenceNo) confidence += 0.1;
  if (merchant) confidence += 0.05;
  if (txType === 'bill_due') confidence -= 0.1;
  if (isPromoBait) confidence -= 0.25;

  const clamped = Math.max(0.1, Math.min(0.99, Number(confidence.toFixed(2))));
  const isAmbiguous = clamped < 0.85 || isPromoBait || (!bankName && !accountLast4);

  return {
    txType,
    amountMinor,
    currency,
    bankName,
    accountLast4,
    merchant,
    referenceNo,
    balanceMinor,
    confidence: clamped,
    isAmbiguous,
  };
}

function detectTxType(text: string): TxTypeDb {
  if (REFUND_REGEX.test(text)) return 'refund';
  if (BILL_DUE_REGEX.test(text) && !DEBIT_REGEX.test(text)) return 'bill_due';
  if (CREDIT_REGEX.test(text) && !DEBIT_REGEX.test(text)) return 'credit';
  if (DEBIT_REGEX.test(text)) return 'debit';
  if (BALANCE_INFO_REGEX.test(text)) return 'balance_info';
  return 'unknown';
}

function normalizeCurrency(token: string): string {
  const t = token.toLowerCase().replace('.', '');
  if (t === '$' || t === 'usd') return 'USD';
  if (t === '€' || t === 'eur') return 'EUR';
  if (t === '£' || t === 'gbp') return 'GBP';
  return 'INR';
}

function parseMinorUnits(rawNumber: string): number | null {
  const cleaned = rawNumber.replace(/,/g, '');
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

function detectBankName(sender: string, body: string): string | null {
  const combined = `${sender} ${body}`;
  for (const bank of BANK_PATTERNS) {
    if (bank.regex.test(combined)) return bank.name;
  }
  return null;
}

function extractMerchant(text: string, bankName: string | null): string | null {
  for (const pattern of MERCHANT_PATTERNS) {
    const raw = pattern.exec(text)?.[1]?.trim();
    if (!raw) continue;
    const cleaned = raw.replace(/\s+/g, ' ');
    if (cleaned.length < 2) continue;
    if (/^(your|the|a\/c|account|card|upi|inr|rs\.?|neft|imps)$/i.test(cleaned)) continue;
    if (bankName && cleaned.toLowerCase() === bankName.toLowerCase()) continue;
    return cleaned;
  }
  return null;
}
