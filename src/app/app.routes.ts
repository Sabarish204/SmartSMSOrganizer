import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'messages', pathMatch: 'full' },
  {
    path: 'messages',
    loadComponent: () =>
      import('./features/messages/messages.page').then((m) => m.MessagesPageComponent),
  },
  {
    path: 'reminders',
    loadComponent: () =>
      import('./features/reminders/reminders.page').then((m) => m.RemindersPageComponent),
  },
  {
    path: 'finance',
    loadComponent: () =>
      import('./features/finance/finance.page').then((m) => m.FinancePageComponent),
  },
  {
    path: 'compose',
    loadComponent: () =>
      import('./features/compose/compose.page').then((m) => m.ComposePageComponent),
  },
  {
    path: 'conversations/:id',
    loadComponent: () =>
      import('./features/conversations/conversation.page').then((m) => m.ConversationPageComponent),
  },
  {
    path: 'transactions/:id',
    loadComponent: () =>
      import('./features/transactions/transaction-detail.page').then(
        (m) => m.TransactionDetailPageComponent
      ),
  },
  {
    path: 'insights',
    loadComponent: () =>
      import('./features/transactions/transactions.page').then((m) => m.TransactionsPageComponent),
  },
  {
    path: 'otp',
    loadComponent: () => import('./features/otp/otp.page').then((m) => m.OtpPageComponent),
  },
  {
    path: 'search',
    loadComponent: () => import('./features/search/search.page').then((m) => m.SearchPageComponent),
  },
  {
    path: 'backup',
    loadComponent: () => import('./features/backup/backup.page').then((m) => m.BackupPageComponent),
  },
  {
    path: 'spam',
    loadComponent: () => import('./features/spam/spam.page').then((m) => m.SpamPageComponent),
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./features/settings/settings.page').then((m) => m.SettingsPageComponent),
  },
  {
    path: 'settings/privacy',
    loadComponent: () =>
      import('./features/settings/privacy.page').then((m) => m.PrivacyPageComponent),
  },
  {
    path: 'settings/rules',
    loadComponent: () =>
      import('./features/settings/rules.page').then((m) => m.RulesPageComponent),
  },
  {
    path: 'settings/backups',
    loadComponent: () =>
      import('./features/settings/backup-history.page').then((m) => m.BackupHistoryPageComponent),
  },
  {
    path: 'settings/trash',
    loadComponent: () =>
      import('./features/settings/trash.page').then((m) => m.TrashPageComponent),
  },
  // Legacy redirects
  { path: 'home', redirectTo: 'messages', pathMatch: 'full' },
  { path: 'inbox', redirectTo: 'messages', pathMatch: 'full' },
  { path: 'categories', redirectTo: 'messages', pathMatch: 'full' },
  { path: '**', redirectTo: 'messages' },
];
