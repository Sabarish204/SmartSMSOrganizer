# SmartSMS Organizer — System Architecture

## 1. Executive Summary

**SmartSMS Organizer** is a privacy-first, offline-first hybrid Android SMS Organizer targeting the **OnePlus 15R** (OxygenOS 16 / Android 16, API 36). It combines a modern **Angular 21 (zoneless + Signals) + Ionic 9** mobile interface with **8 custom Kotlin Capacitor 8 native plugins**, **SQLite local persistence with FTS5**, and **AES-256-GCM encrypted Google Drive `appDataFolder` backup and restore** — with zero backend server and zero external AI/analytics APIs.

---

## 2. Verified Environment & Dependency Compatibility Matrix

Verified directly against this build environment and the live npm registry on `2026-12-27`:

### Local Build Toolchain
| Tool | Detected Version | Requirement / Notes |
|---|---|---|
| OS | Ubuntu 24.04.5 LTS (x86_64) | Matches GitHub Actions `ubuntu-latest` |
| Node.js | `v22.23.5` | Satisfies Angular 21 (`^20.19.0 \|\| ^22.12.0 \|\| >=24.0.0`) & Capacitor 8 (`>=22`) |
| npm | `12.2.2` | Ready |
| Git | `2.56.1` | Ready |
| JDK | OpenJDK `21.0.13` | Required by Capacitor 8 & AGP 8.13+ |
| Gradle (system) | `8.8` | Project will use Gradle Wrapper (`gradlew`) pinned to `8.14.3` for AGP `8.13` |
| Android SDK | `/opt/android-sdk` | Platforms: `android-34`, `android-35`, **`android-36`**; Build-Tools: `33.0.2`, `34.0.0`, `35.0.0` (install `36.0.0` via `sdkmanager` if required by AGP) |
| Disk / RAM | 85 GB free / 15 GB RAM | Plenty for Android/Gradle builds |

### Pinned Application Stack (Verified Compatible)
| Layer | Package | Selected Version | Rationale |
|---|---|---|---|
| Frontend Framework | `@angular/core` (LTS) | `21.2.28` | Angular 21 is in LTS until June 2027, defaults to zoneless + Vitest, and is required by `lucide-angular@1.0.0` (`peerDependencies: 13.x - 21.x`) |
| Angular CLI | `@angular/cli` | `21.2.34` | Matches Angular 21 |
| UI Framework | `@ionic/angular` | `9.1.2` | First-class Angular 21 zoneless support + Capacitor 7/8 support |
| Hybrid Runtime | `@capacitor/core` / `cli` / `android` | `8.7.2` | Targets Android 16 (API 36), built-in edge-to-edge `SystemBars`, mature plugin ecosystem (avoids brand-new Capacitor 9 / AGP 9 breaking changes) |
| Local Database | `@capacitor-community/sqlite` | `8.1.1` | Officially supports `@capacitor/core >=8.0.0` |
| Official Cap Plugins | `@capacitor/{app,clipboard,haptics,keyboard,network,splash-screen,status-bar}` | `8.x` | Matched to Capacitor 8.7.2 |
| Icons | `@lucide/angular` | `1.96.0` | Official maintained replacement for deprecated `lucide-angular`; supports `@angular/core >=17.0.0` |
| Analytics Charts | `echarts` | `6.1.0` | Tree-shakable Apache ECharts for Financial Insights |
| Reactive | `rxjs` | `7.8.2` | Satisfies Angular 21 & Ionic 9 |
| Language | `typescript` | `5.9.3` | Latest TS 5.x compatible with Angular 21 |
| Unit Testing | `vitest` (via `@angular/build:unit-test`) | `4.1.12` | Angular 21 default test runner (`^4.0.8`) |
| Linting | `angular-eslint` | `21.4.0` | Modern ESLint flat config matching Angular 21 |

> **Why NOT Angular 22 or Capacitor 9 right now?**
> - Angular 21 is in active LTS through June 2027 with first-class zoneless + Vitest + Ionic 9 support.
> - Capacitor 9 shipped on Nov 30, 2026 with AGP 9 breaking changes across community plugins. Capacitor 8.7.2 targets API 36 (OnePlus 15R Android 16) cleanly with `@capacitor-community/sqlite@8.1.1`.

---

## 3. High-Level Architecture

```mermaid
flowchart TB
    subgraph UI["Angular 21 + Ionic 9 (Zoneless + Signals)"]
        Pages["Feature Pages\n(Dashboard, Inbox, Categories, OTP,\nTransactions, Reminders, Search, Backup, Settings)"]
        Shared["Shared UI Components\n(Cards, Badges, Skeletons, Empty/Error, Charts)"]
        Engine["Offline Domain Engines\n(Classifier, OTP Extractor, Tx Parser, Search, Crypto)"]
    end

    subgraph Data["Data Access Layer"]
        Repos["Repositories\n(Sms, Conversation, Tx, Reminder, Rule, Backup)"]
        DAOs["Parameterized SQL DAOs"]
        DB["SQLite (WAL + FTS5)\nsmartsms_organizer.db"]
    end

    subgraph Native["Android Kotlin Layer (Capacitor 8 Plugins)"]
        SMS["SmsReader / SmsReceiver /\nSmsSender / SmsRole / SmsRestore"]
        SYS["NotificationPlugin / SecureStoragePlugin /\nDeviceInfoPlugin"]
        BG["WorkManager + BroadcastReceivers +\nHeadlessSmsSendService"]
    end

    subgraph OS["Android 16 OS & Cloud"]
        Provider["Telephony SMS Provider &\nContacts / SubscriptionManager"]
        Keystore["Android Keystore &\nBiometricPrompt"]
        Drive["Google Drive API\n(appDataFolder — Encrypted .enc only)"]
    end

    Pages --> Shared
    Pages --> Engine
    Pages --> Repos
    Engine --> Repos
    Repos --> DAOs --> DB
    Engine -->|"TypeScript Interfaces\n(with Web Mocks)"| SMS
    Engine --> SYS
    SMS --> Provider
    SMS --> BG
    SYS --> Keystore
    SYS --> BG
    Engine -->|"HTTPS + OAuth 2.0\nAES-256-GCM Ciphertext"| Drive
```

---

## 4. Strict Responsibility Boundaries

| Layer | Owns | Must NOT Do |
|---|---|---|
| **Angular (TypeScript)** | UI, navigation, Signals/RxJS state, offline categorization, OTP extraction, transaction parsing, search orchestration, reminder logic, backup serialization & AES-256-GCM encryption orchestration | Direct browser SMS hacks, unparameterized SQL, logging sensitive content, storing secrets in `localStorage` |
| **Kotlin Native Plugins** | Android SMS Provider read/write, incoming/outgoing SMS, Default SMS Role (`RoleManager`), dual-SIM `SubscriptionManager`, runtime permissions, native notifications, `WorkManager` scheduling, `AndroidKeyStore`, `BiometricPrompt`, Google OAuth native token flow | Duplicating UI business logic, bypassing Android SMS restrictions, logging SMS bodies/OTPs |
| **SQLite** | Local persistence, migrations, indexes, FTS5 search, transactions, `dedup_hash` deduplication | Storing OAuth tokens or raw encryption keys |
| **Google Drive (`appDataFolder`)** | Optional encrypted backup archive storage & retrieval | Receiving plaintext SMS, acting as a live sync backend |

---

## 5. Repository Layout

```text
SmartSMSOrganizer/
├── .github/workflows/
│   ├── android-apk.yml          # Debug APK CI (Phase 11)
│   └── android-release.yml      # Signed Release APK CI (Phase 11)
├── src/
│   ├── app/
│   │   ├── core/                # Native plugin bridges + web mocks, logger, guards, theme, crypto
│   │   ├── shared/              # Reusable UI components, pipes, directives
│   │   ├── data-access/         # DatabaseService, migrations, DAOs, repositories, domain models
│   │   ├── features/
│   │   │   ├── dashboard/
│   │   │   ├── inbox/
│   │   │   ├── conversations/
│   │   │   ├── categories/
│   │   │   ├── otp/
│   │   │   ├── transactions/
│   │   │   ├── reminders/
│   │   │   ├── spam/
│   │   │   ├── search/
│   │   │   ├── backup/
│   │   │   └── settings/
│   │   └── theme/               # Design tokens, light/dark/accent CSS variables, typography
│   └── testing/                 # Deterministic synthetic SMS generator (10k+ scale)
├── android/app/src/main/
│   ├── java/nativeplugins/      # 8 custom Kotlin Capacitor plugins + receivers/services
│   └── AndroidManifest.xml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── SMS_INTEGRATION.md
│   ├── BACKUP_RESTORE.md
│   ├── SECURITY.md
│   └── TESTING.md
├── screenshots/
├── DEVELOPMENT_PROGRESS.md
├── TODO.md
├── BUILD_AND_TEST.md
├── README.md
├── capacitor.config.ts
├── angular.json
├── package.json
└── tsconfig.json
```

---

## 6. UI/UX & Navigation Design System

### Bottom Navigation (5 Primary Tabs)
1. **Home** — Greeting, date, summary KPIs (Total, Unread, Important), quick category chips, recent OTPs, upcoming reminders, recent financial activity, customizable section order/visibility.
2. **Inbox** — Grouped conversations, pinned/archived filters, unread badges, swipe actions (archive/pin/mark read/delete), pull-to-refresh, FAB compose.
3. **Categories** — 12 smart categories with counts & category colors, quick access to OTP Manager, Spam, Bills, Offers, Travel.
4. **Insights** — Financial dashboard with Apache ECharts (debit vs credit trend, category spend/activity, bank breakdown, monthly/weekly toggle).
5. **Settings** — Default SMS status, SIM defaults, Theme/Accent/Font Scale, Dashboard customization, Rules, Backup & Restore, Privacy & Security, Blocked senders, Diagnostics.

### Contextual / Secondary Routes
- `/conversations/:id` (thread view, SIM picker, star/delete/block/create reminder/change category)
- `/otp` (OTP Manager with copy, expiry hints, search, cleanup settings)
- `/transactions/:id` (transaction details, manual edit, source SMS link)
- `/reminders` (list, create/edit, recurring, snooze, complete)
- `/search` (global FTS5 search, history, chips/filters)
- `/backup` (Google Drive connect, passphrase, backup/schedule/history, restore preview/merge)
- `/spam` & `/settings/blocked`
- `/settings/privacy` & `/settings/rules`

### Design Tokens (2027-Inspired)
- **Light Theme:** Soft white `#F8FAFC` background, pure white `#FFFFFF` elevated cards, deep navy `#0F172A` primary text, refined blue `#2563EB` accent, hairline borders `#E2E8F0`.
- **Dark Theme:** Deep navy/charcoal `#0B1120` background, elevated `#131C31` cards, crisp `#F1F5F9` text, luminous blue `#60A5FA` accent.
- **Category Palette:** Transactions `#10B981`, Personal `#3B82F6`, OTP `#8B5CF6`, Promotions `#F97316`, Spam `#EF4444`, Reminders `#F59E0B`, Banking `#0EA5E9`, Bills `#14B8A6`, Offers `#EC4899`, Travel `#6366F1`, Business `#64748B`, Unknown `#94A3B8`.
- **Accessibility:** WCAG AA contrast, scalable root typography (`0.9x – 1.3x`), `min-height: 48px` touch targets, `env(safe-area-inset-*)` edge-to-edge compliance for Android 16.

---

## 7. Phased Roadmap & Acceptance Criteria

| Phase | Scope | Exit / Acceptance Criteria |
|---|---|---|
| **0** | Discovery & Architecture *(current)* | Environment verified, compatibility matrix locked, all 6 architecture docs + roadmap created, user approved |
| **1** | Project Foundation | Angular 21 + Ionic 9 + Capacitor 8 + Android platform, themes, nav shell, lint, Vitest, SQLite dep, initial debug APK builds cleanly |
| **2** | Premium UI | All 11 feature screens navigable with synthetic data, light/dark/system themes, custom accent, skeletons/empty/error states |
| **3** | Database | SQLite v1 migrations, all 12 tables + FTS5, DAOs/repositories, pagination, dedup, verified with 10k synthetic SMS |
| **4** | Native Android Integration | All 8 Kotlin plugins + receivers/services/manifest for Default SMS App role, dual SIM, real SMS read/receive/send/notifications |
| **5** | Smart Organization | Offline rule-based classifier (12 categories), OTP extractor, transaction parser, user rules & manual overrides, unit tested |
| **6** | Reminders & Notifications | Manual & SMS-linked reminders, recurrence, snooze, WorkManager scheduling, Android 13+ notification channels |
| **7** | Google Drive Backup | Native OAuth 2.0 (`drive.appdata`), AES-256-GCM + PBKDF2, gzip, manual & scheduled backup, history & retry |
| **8** | Google Drive Restore | Drive listing, preview, passphrase decrypt, SHA-256/GCM verification, dedup merge, optional system SMS restore |
| **9** | Security & Performance | Biometric lock, `FLAG_SECURE`, Keystore verification, privacy controls, 10k+ SMS benchmark verification |
| **10** | Testing & Bug Fixing | Full automated test suites + OnePlus 15R real-device sign-off, all critical/high bugs resolved |
| **11** | GitHub Actions | `android-apk.yml` + `android-release.yml` validated, debug APK artifact verified, secrets documented |
| **12** | Final Delivery & Portfolio | Secret scan, synthetic screenshots, polished README/docs, portfolio-ready repository |

---

## 8. Companion Documentation

- [DATABASE.md](./DATABASE.md) — Schema, indexes, FTS5, migrations, deduplication
- [SMS_INTEGRATION.md](./SMS_INTEGRATION.md) — Default SMS app requirements & 8 plugin contracts
- [BACKUP_RESTORE.md](./BACKUP_RESTORE.md) — Google OAuth 2.0, AES-256-GCM envelope, backup/restore pipeline
- [SECURITY.md](./SECURITY.md) — Privacy model, threat matrix, Android hardening, portfolio sanitization
- [TESTING.md](./TESTING.md) — Test pyramid, synthetic data policy, OnePlus 15R checklist
