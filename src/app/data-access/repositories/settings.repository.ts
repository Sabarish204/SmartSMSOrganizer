import { Injectable, inject } from '@angular/core';
import { BackupMetadataDao } from '../dao/backup-metadata.dao';
import { BlockedSenderDao } from '../dao/blocked-sender.dao';
import { ClassificationRuleDao } from '../dao/classification-rule.dao';
import { SearchHistoryDao } from '../dao/search-history.dao';
import { UserPreferenceDao } from '../dao/user-preference.dao';
import {
  BackupMetadataRow,
  BlockedSenderRow,
  ClassificationRuleRow,
  SearchHistoryRow,
} from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class SettingsRepository {
  private readonly prefs = inject(UserPreferenceDao);
  private readonly rules = inject(ClassificationRuleDao);
  private readonly blocked = inject(BlockedSenderDao);
  private readonly history = inject(SearchHistoryDao);
  private readonly backups = inject(BackupMetadataDao);

  setPreference<T>(key: string, value: T): Promise<void> {
    return this.prefs.set(key, value);
  }
  getPreference<T>(key: string, fallback: T): Promise<T> {
    return this.prefs.get(key, fallback);
  }

  saveRule(rule: ClassificationRuleRow): Promise<void> {
    return this.rules.upsert(rule);
  }
  setRuleEnabled(id: string, enabled: boolean): Promise<void> {
    return this.rules.setEnabled(id, enabled);
  }
  deleteRule(id: string): Promise<void> {
    return this.rules.deleteById(id);
  }
  getEnabledRules(): Promise<ClassificationRuleRow[]> {
    return this.rules.findEnabled();
  }
  getAllRules(): Promise<ClassificationRuleRow[]> {
    return this.rules.findAll();
  }

  getBlockedSenders(): Promise<BlockedSenderRow[]> {
    return this.blocked.findAll();
  }
  unblockSender(id: number): Promise<void> {
    return this.blocked.unblockById(id);
  }

  recordSearch(query: string, filterJson: string | null = null): Promise<void> {
    return this.history.record(query, filterJson);
  }
  getRecentSearches(limit = 10): Promise<SearchHistoryRow[]> {
    return this.history.findRecent(limit);
  }
  clearSearchHistory(): Promise<void> {
    return this.history.clearAll();
  }

  recordBackup(row: BackupMetadataRow): Promise<void> {
    return this.backups.upsert(row);
  }
  getBackupHistory(limit = 30): Promise<BackupMetadataRow[]> {
    return this.backups.findRecent(limit);
  }
  getLastSuccessfulBackup(): Promise<BackupMetadataRow | null> {
    return this.backups.findLastSuccessful();
  }
}
