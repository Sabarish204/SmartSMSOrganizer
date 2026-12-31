import { Injectable, inject } from '@angular/core';
import { CategoryId } from '../models/category.model';
import { SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { ClassificationRuleRow } from '../../data-access/models/db-entities';
import { FinanceRepository } from '../../data-access/repositories/finance.repository';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { IngestSmsRequest, SmsRepository } from '../../data-access/repositories/sms.repository';
import { normalizeAddress } from '../../data-access/utils/dedup.util';
import { ClassificationResult, classifySms } from './classifier.engine';

export interface OrganizedIngestResult {
  messageId: number | null;
  duplicate: boolean;
  classification: ClassificationResult;
}

export interface PreloadedClassificationContext {
  blockedSenders: Set<string>;
  userRules: ClassificationRuleRow[];
}

/**
 * Orchestrates 100% offline SMS categorization, OTP extraction, transaction parsing,
 * and safe user-correction persistence via SQLite repositories.
 */
@Injectable({ providedIn: 'root' })
export class SmartOrganizationService {
  private readonly smsRepo = inject(SmsRepository);
  private readonly financeRepo = inject(FinanceRepository);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly smsDao = inject(SmsMessageDao);

  async loadClassificationContext(): Promise<PreloadedClassificationContext> {
    const [blockedList, userRules] = await Promise.all([
      this.settingsRepo.getBlockedSenders(),
      this.settingsRepo.getEnabledRules(),
    ]);
    return {
      blockedSenders: new Set(blockedList.map((b) => b.address_normalized)),
      userRules,
    };
  }

  async classifyAndIngest(
    req: IngestSmsRequest,
    isSavedContact = false,
    preloaded?: PreloadedClassificationContext
  ): Promise<OrganizedIngestResult> {
    const ctx = preloaded ?? (await this.loadClassificationContext());

    const classification = classifySms(req.address, req.body, {
      blockedSenders: ctx.blockedSenders,
      userRules: ctx.userRules,
      isSavedContact,
    });

    const ingestResult = await this.smsRepo.ingestMessage({
      ...req,
      categoryId: classification.categoryId,
      categorySource: classification.source,
      otpCode: classification.otp?.otpCode ?? null,
    });

    if (!ingestResult.duplicate && ingestResult.id !== null) {
      await this.smsDao.updateCategory(
        ingestResult.id,
        classification.categoryId,
        classification.source,
        classification.score,
        classification.matchedRuleId
      );

      if (classification.transaction) {
        const msgRow = await this.smsDao.findById(ingestResult.id);
        if (msgRow) {
          await this.financeRepo.recordTransaction({
            message_id: msgRow.id,
            dedup_hash: msgRow.dedup_hash,
            tx_type: classification.transaction.txType,
            amount_minor: classification.transaction.amountMinor,
            currency: classification.transaction.currency,
            bank_name: classification.transaction.bankName,
            account_last4: classification.transaction.accountLast4,
            merchant: classification.transaction.merchant,
            reference_no: classification.transaction.referenceNo,
            balance_minor: classification.transaction.balanceMinor,
            tx_timestamp_ms: msgRow.timestamp_ms,
            confidence: classification.transaction.confidence,
            is_ambiguous: classification.transaction.isAmbiguous ? 1 : 0,
            is_manual_override: 0,
            notes: null,
          });
        }
      }
    }

    return {
      messageId: ingestResult.id,
      duplicate: ingestResult.duplicate,
      classification,
    };
  }

  /**
   * Manually corrects a message category and optionally saves a persistent
   * sender rule so future messages from that sender honor the user's choice.
   */
  async applyManualCorrection(options: {
    messageId: number;
    conversationId: number;
    senderAddress: string;
    newCategoryId: CategoryId;
    rememberForSender: boolean;
  }): Promise<void> {
    await this.smsRepo.overrideCategory(
      options.messageId,
      options.conversationId,
      options.newCategoryId
    );

    if (options.rememberForSender) {
      const now = Date.now();
      const norm = normalizeAddress(options.senderAddress);
      const rule: ClassificationRuleRow = {
        id: `user_sender_${norm}`,
        name: `Always route ${options.senderAddress} to ${options.newCategoryId}`,
        match_field: 'sender',
        match_type: 'exact',
        pattern: options.senderAddress.trim(),
        target_category_id: options.newCategoryId,
        priority: 10,
        is_enabled: 1,
        is_user_defined: 1,
        hit_count: 1,
        created_at: now,
        updated_at: now,
      };
      await this.settingsRepo.saveRule(rule);
    }
  }
}
