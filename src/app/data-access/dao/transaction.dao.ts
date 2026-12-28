import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { SqlValue, TransactionRow, TxTypeDb } from '../models/db-entities';

export interface TransactionFilter {
  txType?: TxTypeDb;
  bankName?: string;
  fromMs?: number;
  toMs?: number;
  limit?: number;
  offset?: number;
}

@Injectable({ providedIn: 'root' })
export class TransactionDao {
  private readonly db = inject(DatabaseService);

  async insertIgnoreDuplicate(input: Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'>): Promise<number | null> {
    const now = Date.now();
    const res = await this.db.run(
      `INSERT OR IGNORE INTO transactions (
        message_id, dedup_hash, tx_type, amount_minor, currency, bank_name, account_last4,
        merchant, reference_no, balance_minor, tx_timestamp_ms, confidence,
        is_ambiguous, is_manual_override, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.message_id,
        input.dedup_hash,
        input.tx_type,
        input.amount_minor,
        input.currency,
        input.bank_name,
        input.account_last4,
        input.merchant,
        input.reference_no,
        input.balance_minor,
        input.tx_timestamp_ms,
        input.confidence,
        input.is_ambiguous,
        input.is_manual_override,
        input.notes,
        now,
        now,
      ]
    );
    return res.changes > 0 ? res.lastInsertId : null;
  }

  async findFiltered(filter: TransactionFilter = {}): Promise<TransactionRow[]> {
    const clauses: string[] = [];
    const params: SqlValue[] = [];
    if (filter.txType) {
      clauses.push('tx_type = ?');
      params.push(filter.txType);
    }
    if (filter.bankName) {
      clauses.push('bank_name = ?');
      params.push(filter.bankName);
    }
    if (filter.fromMs !== undefined) {
      clauses.push('tx_timestamp_ms >= ?');
      params.push(filter.fromMs);
    }
    if (filter.toMs !== undefined) {
      clauses.push('tx_timestamp_ms <= ?');
      params.push(filter.toMs);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;
    return this.db.query<TransactionRow>(
      `SELECT * FROM transactions ${where} ORDER BY tx_timestamp_ms DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
  }

  async getTotals(fromMs?: number, toMs?: number): Promise<{ debitMinor: number; creditMinor: number }> {
    const clauses: string[] = [];
    const params: SqlValue[] = [];
    if (fromMs !== undefined) {
      clauses.push('tx_timestamp_ms >= ?');
      params.push(fromMs);
    }
    if (toMs !== undefined) {
      clauses.push('tx_timestamp_ms <= ?');
      params.push(toMs);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await this.db.query<{ debit_sum: number; credit_sum: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN tx_type = 'debit' THEN amount_minor ELSE 0 END), 0) AS debit_sum,
         COALESCE(SUM(CASE WHEN tx_type IN ('credit', 'refund') THEN amount_minor ELSE 0 END), 0) AS credit_sum
       FROM transactions ${where}`,
      params
    );
    return {
      debitMinor: rows[0]?.debit_sum ?? 0,
      creditMinor: rows[0]?.credit_sum ?? 0,
    };
  }

  async updateManualOverride(
    id: number,
    patch: { merchant: string; amountMinor: number; txType: TxTypeDb; notes?: string | null }
  ): Promise<void> {
    await this.db.run(
      `UPDATE transactions
       SET merchant = ?, amount_minor = ?, tx_type = ?, notes = ?,
           is_manual_override = 1, is_ambiguous = 0, updated_at = ?
       WHERE id = ?`,
      [patch.merchant, patch.amountMinor, patch.txType, patch.notes ?? null, Date.now(), id]
    );
  }
}
