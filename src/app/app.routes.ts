import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  {
    path: 'home',
    loadComponent: () =>
      import('./features/dashboard/dashboard.page').then((m) => m.DashboardPageComponent),
  },
  {
    path: 'inbox',
    loadComponent: () => import('./features/inbox/inbox.page').then((m) => m.InboxPageComponent),
  },
  {
    path: 'conversations/:id',
    loadComponent: () =>
      import('./features/conversations/conversation.page').then((m) => m.ConversationPageComponent),
  },
  {
    path: 'categories',
    loadComponent: () =>
      import('./features/categories/categories.page').then((m) => m.CategoriesPageComponent),
  },
  {
    path: 'insights',
    loadComponent: () =>
      import('./features/transactions/transactions.page').then((m) => m.TransactionsPageComponent),
  },
  {
    path: 'transactions/:id',
    loadComponent: () =>
      import('./features/transactions/transaction-detail.page').then(
        (m) => m.TransactionDetailPageComponent
      ),
  },
  {
    path: 'otp',
    loadComponent: () => import('./features/otp/otp.page').then((m) => m.OtpPageComponent),
  },
  {
    path: 'reminders',
    loadComponent: () =>
      import('./features/reminders/reminders.page').then((m) => m.RemindersPageComponent),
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
  { path: '**', redirectTo: 'home' },
];
