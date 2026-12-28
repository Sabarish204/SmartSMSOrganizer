import { Injectable, inject } from '@angular/core';
import { TransactionDao, TransactionFilter } from '../dao/transaction.dao';
import { TransactionRow, TxTypeDb } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class FinanceRepository {
  private readonly transactions = inject(TransactionDao);

  recordTransaction(input: Omit<TransactionRow, 'id' | 'created_at' | 'updated_at'>): Promise<number | null> {
    return this.transactions.insertIgnoreDuplicate(input);
  }

  getTransactions(filter?: TransactionFilter): Promise<TransactionRow[]> {
    return this.transactions.findFiltered(filter);
  }

  getTotals(fromMs?: number, toMs?: number): Promise<{ debitMinor: number; creditMinor: number }> {
    return this.transactions.getTotals(fromMs, toMs);
  }

  correctTransaction(
    id: number,
    patch: { merchant: string; amountMinor: number; txType: TxTypeDb; notes?: string | null }
  ): Promise<void> {
    return this.transactions.updateManualOverride(id, patch);
  }
}
