import { SmsMessageItem, TransactionItem } from '../models/sms.model';

export interface BankAccountSummary {
  key: string;
  label: string;
  bankName: string;
  accountLast4: string;
  balanceMinor: number;
  updatedAtMs: number;
  latestTransactionId?: number;
  conversationId: number;
}

const AVBL_BALANCE_REGEX =
  /(?:avbl|avl|available|clr|clear|net|total)?\s*bal(?:ance)?[^.\n]{0,36}?(?:inr|rs\.?|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

const ACCT_LAST4_REGEX =
  /(?:a\/c|acct|account|card|xx|x{2,4}|ending\s+(?:with|in)|no\.?)\s*[xX*\s-]*(\d{4})\b/i;

/**
 * Aggregates unique bank/card/wallet accounts and their latest available balance
 * from parsed transactions and SMS bodies containing balance statements.
 * Pure, offline, and never claims bank verification.
 */
export function aggregateFinanceAccounts(
  transactions: readonly TransactionItem[],
  messages: readonly SmsMessageItem[]
): BankAccountSummary[] {
  const map = new Map<string, BankAccountSummary>();

  // 1. Seed from structured transactions with explicit balanceMinor.
  for (const tx of transactions) {
    if (typeof tx.balanceMinor !== 'number' || !Number.isFinite(tx.balanceMinor)) continue;
    const bank = normalizeBankLabel(tx.bankName || 'Account');
    const last4 = (tx.accountLast4 || '').replace(/\D/g, '').slice(-4);
    const key = `${bank}|${last4 || 'MAIN'}`;
    const existing = map.get(key);
    if (!existing || tx.timestampMs > existing.updatedAtMs) {
      map.set(key, {
        key,
        label: last4 ? `${bank} XX${last4}` : bank,
        bankName: bank,
        accountLast4: last4,
        balanceMinor: tx.balanceMinor,
        updatedAtMs: tx.timestampMs,
        latestTransactionId: tx.id,
        conversationId: tx.conversationId,
      });
    }
  }

  // 2. Also scan incoming SMS messages containing "Avbl bal Rs/INR/₹..." for accounts
  //    (e.g. balance-alert or provident fund SMS that may not have a debit/credit row).
  for (const msg of messages) {
    const balMatch = msg.body.match(AVBL_BALANCE_REGEX);
    if (!balMatch) continue;
    const rawAmt = balMatch[1].replace(/,/g, '');
    const parsedRupees = Number.parseFloat(rawAmt);
    if (!Number.isFinite(parsedRupees) || parsedRupees < 0) continue;
    const balanceMinor = Math.round(parsedRupees * 100);

    const last4Match = msg.body.match(ACCT_LAST4_REGEX);
    const last4 = last4Match?.[1] ?? '';
    const bank = inferBankFromSenderOrBody(msg.address, msg.body);
    const key = `${bank}|${last4 || 'MAIN'}`;
    const existing = map.get(key);
    if (!existing || msg.timestampMs > existing.updatedAtMs) {
      map.set(key, {
        key,
        label: last4 ? `${bank} XX${last4}` : bank,
        bankName: bank,
        accountLast4: last4,
        balanceMinor,
        updatedAtMs: msg.timestampMs,
        latestTransactionId: msg.transactionId,
        conversationId: msg.conversationId,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

function normalizeBankLabel(raw: string): string {
  const clean = raw.replace(/\b(?:bank|ltd|limited|india|payments)\b/gi, '').trim();
  if (!clean) return raw.trim().toUpperCase();
  return clean.toUpperCase();
}

function inferBankFromSenderOrBody(address: string, body: string): string {
  const combined = `${address} ${body}`.toUpperCase();
  if (combined.includes('KOTAK')) return 'KOTAK';
  if (combined.includes('HDFC')) return 'HDFC';
  if (combined.includes('ICICI')) return 'ICICI';
  if (combined.includes('SBI')) return 'SBI';
  if (combined.includes('AXIS')) return 'AXIS';
  if (combined.includes('EPFO')) return 'EPFO';
  if (combined.includes('IPPB') || combined.includes('INDIA POST')) return 'IPPB';
  if (combined.includes('PAYTM')) return 'PAYTM';
  if (combined.includes('IDFC')) return 'IDFC';
  if (combined.includes('BOB') || combined.includes('BARODA')) return 'BOB';
  if (combined.includes('PNB')) return 'PNB';
  if (combined.includes('CANARA')) return 'CANARA';
  if (combined.includes('INDUS')) return 'INDUSIND';
  if (combined.includes('YESB') || combined.includes('YES BANK')) return 'YES';
  if (combined.includes('FEDERAL')) return 'FEDERAL';
  const senderToken = address.replace(/^[A-Z]{2}-/i, '').replace(/-[A-Z]$/i, '').trim();
  return senderToken.slice(0, 12).toUpperCase() || 'ACCOUNT';
}
