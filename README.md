# SmartSMS Organizer

A **privacy-first, offline-first Android SMS Organizer** engineered for personal use on **OnePlus 15R (OxygenOS 16 / Android 16, API 36)** and portfolio showcase.

Built with **Angular 21**, **Ionic 9**, **Capacitor 8**, **Kotlin**, **SQLite (FTS5)**, **Apache ECharts 6**, and **AES-256-GCM encrypted Google Drive (`appDataFolder`) backup & restore** — with **zero external SMS backends, zero third-party AI APIs, and zero telemetry**.

---

## Highlights

- **Full Default SMS App Architecture (Kotlin + Capacitor 8):** Custom native plugins with `RoleManager.ROLE_SMS` support, `SMS_DELIVER` / `WAP_PUSH_DELIVER` / `SMS_RECEIVED` receivers, `HeadlessSmsSendService`, dual-SIM send/display support, boot-reschedule receiver, and privacy-aware native notifications with `IS_SENSITIVE` OTP clipboard copying.
- **100% Offline Smart Organization Engine:** Rule-based classifier across 12 categories (`All Messages`, `Personal`, `Banking`, `Transactions`, `OTP`, `Bills`, `Promotions`, `Offers`, `Travel`, `Business`, `Spam`, `Unknown Senders`), alphanumeric & numeric OTP extraction, financial SMS parsing (INR & major currencies, debit/credit/UPI/ref/balance, ambiguous-message protection), and ReDoS-safe user-defined rules with manual overrides.
- **Local SQLite + FTS5 Persistence:** 13 normalized tables, checksummed transactional migrations, composite/partial indexes, `dedup_hash` deduplication, paginated DAOs/repositories, and live FTS5 full-text search — benchmarked with **10,000 synthetic SMS records in `1,571 ms`**.
- **Reminders & Background Work:** Manual and SMS-linked reminders with recurring rules (month-end/leap-year safe), snooze/complete actions, `WorkManager` background scheduling, and `BootRescheduleReceiver`.
- **Encrypted Google Drive Backup & Restore:** User passphrase → **PBKDF2-HMAC-SHA256 (`210,000` iterations)** → **AES-256-GCM** compressed binary envelope (`SSMS`) uploaded to Google Drive's private **`appDataFolder`** scope (multipart ≤ 1 MB / resumable > 1 MB). Restore verifies SHA-256 before touching SQLite, supports non-destructive merge, `dedup_hash` re-linking, FTS5 rebuild, and chunked role-gated system SMS restoration.
- **Hardened Security & Privacy:** `android:allowBackup="false"`, `android:fullBackupContent="false"`, Android 12+ `data_extraction_rules.xml` (blocks OS cloud backup & device-to-device transfer), `usesCleartextTraffic="false"`, hardware `AndroidKeyStore` token storage, `BiometricPrompt` app lock with auto-lock delays (`0` / `60` / `300` / `900s`), native `FLAG_SECURE` screen protection, and privacy-redacting `AppLoggerService`.
- **Automated CI/CD (GitHub Actions):** Debug APK workflow (`SMS-Organizer-Debug-APK`, 14-day retention) and tag/manual Signed Release APK workflow using GitHub Secrets (zero committed keystores).

---

## Tech Stack (Verified & Locked)

| Layer | Technology |
|---|---|
| Frontend | Angular `21.2.x` (standalone, zoneless, Signals), TypeScript `5.9.x`, RxJS `7.8.x` |
| UI & Charts | Ionic `9.1.x`, SCSS design tokens (Light / Dark / System, 4 accents, 4 font scales), `@lucide/angular@1.96.0`, Apache ECharts `6.1.x` (lazy-split) |
| Hybrid Bridge | Capacitor `8.7.x` (`minSdkVersion 26`, `compileSdkVersion 36`, `targetSdkVersion 36`) |
| Native Android | Kotlin `2.1.20` (JVM 21), AndroidX Core KTX `1.17.0`, Coroutines `1.10.1`, WorkManager `2.10.0`, Biometric `1.1.0`, `AndroidKeyStore` |
| Database | `@capacitor-community/sqlite@8.1.1` (SQLite + FTS5) |
| Cloud Backup | Google OAuth 2.0 + Google Drive REST API v3 (`appDataFolder` scope only) |
| Testing & Lint | Vitest `4.1.x`, Node 22 `node:sqlite` real SQLite test driver, JUnit 4, Android Lint, ESLint `10` + `angular-eslint` `21` |
| CI/CD | GitHub Actions (`ubuntu-latest`, Node 22 LTS, JDK 21 Temurin, Gradle `8.14.3` / AGP `8.13.0`) |

---

## Custom Native Kotlin Plugins

All 8 plugins live under `android/app/src/main/java/nativeplugins/` with strongly typed TypeScript contracts in `src/app/core/native/`:

1. `SmsReaderPlugin` — Paginated reading of system SMS/threads & contact resolution
2. `SmsReceiverPlugin` — Foreground event stream + headless event buffer drain
3. `SmsSenderPlugin` — Single/multipart SMS sending with SIM subscription selection
4. `SmsRolePlugin` — `RoleManager.ROLE_SMS` status check & request flow
5. `SmsRestorePlugin` — Role-gated batch restoration into the system SMS provider
6. `NotificationPlugin` — 7 privacy-aware channels, OTP copy action, reminder scheduling
7. `SecureStoragePlugin` — `AndroidKeyStore` AES-256-GCM storage, `BiometricPrompt`, `FLAG_SECURE`
8. `DeviceInfoPlugin` — Dual-SIM metadata & device/permission diagnostics

Supporting Android components under `nativeplugins/core/`: `SmsDeliverReceiver`, `MmsWapPushDeliverReceiver`, `SmsReceivedReceiver`, `HeadlessSmsSendService`, `BootRescheduleReceiver`, `OtpCopyReceiver`, `ReminderWorker`, `BackupWorker`, `NotificationHelper`, `SmsRoleHelper`, `SmsIncomingHelper`, `SmsEventBuffer`.

---

## Application Screens

14 lazy-loaded routes under `src/app/features/`:
- **Bottom Nav:** Home (`dashboard`), Inbox (`inbox`), Categories (`categories`), Insights (`transactions` + Apache ECharts), Settings (`settings`)
- **Contextual Views:** Conversation Thread (`conversations/:id`), OTP Manager (`otp`), Transaction Detail (`transactions/:id`), Reminders (`reminders`), Global FTS5 Search (`search`), Backup & Restore (`backup`), Spam (`spam`), Privacy & App Lock (`settings/privacy`), Custom Classification Rules (`settings/rules`)

---

## Verified Automated Quality Metrics

Measured on Ubuntu 24.04.5 LTS (`Node v22.23.5`, `OpenJDK 21.0.13`, `Android SDK API 36`, `Gradle 8.14.3`):

| Verification | Result |
|---|---|
| ESLint (`npm run lint`) | **0 errors, 0 warnings** |
| Angular / Vitest (`npm run test:ci`) | **19/19 test files, 51/51 tests passed** (`22.59s`) |
| 10,000-SMS SQLite + FTS5 benchmark | **`1,571 ms`** total (insert + triggers + pagination + search) |
| Android JUnit (`:app:testDebugUnitTest`) | **5/5 passed** (`NativeHelpersTest` 4/4, `ExampleUnitTest` 1/1) |
| Android Lint (`:app:lintDebug`) | **0 errors**, 28 non-blocking warnings (`DataExtractionRules` resolved) |
| Debug APK (`apksigner verify` v2) | **Verified** (`14M`, `com.smartsms.organizer`, API 26–36) |
| Signed Release APK test (`:app:assembleRelease`) | **Verified** with ephemeral PKCS12 keystore (`13M`, `:app:lintVitalRelease` passed, `apksigner` v2) |
| Secret & PII static scan | **Clean** (no hardcoded credentials, tokens, keys, or personal data) |

> **Honesty / Pending External Verification:**
> - **Physical OnePlus 15R testing** (`RoleManager.ROLE_SMS`, real SMS send/receive, dual SIM switching, notifications, In-Display Fingerprint, `FLAG_SECURE`, 165 Hz scroll) cannot run in a headless Linux VM — see the sign-off matrix in [docs/TESTING.md](docs/TESTING.md).
> - **Live Google Drive OAuth backup/restore** requires creating your own Google Cloud Android OAuth Client ID mapped to your signing SHA-1 (no backend or secrets included in this repository).
> - **Live GitHub Actions runs** execute automatically after pushing this repository to GitHub (and adding the 4 signing secrets for release tags).

---

## Quick Start & CI/CD

```bash
npm ci
npm run lint
npm run test:ci
npm run build
npx cap sync android
./android/gradlew -p android :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

See [BUILD_AND_TEST.md](BUILD_AND_TEST.md) for device installation, GitHub Actions workflow details, and GitHub Secrets / keystore generation instructions.

---

## Documentation

- [System Architecture & Roadmap](docs/ARCHITECTURE.md)
- [Database Schema & FTS5 Strategy](docs/DATABASE.md)
- [Android SMS Integration & Plugin Contracts](docs/SMS_INTEGRATION.md)
- [Google Drive Backup & Restore](docs/BACKUP_RESTORE.md)
- [Security & Privacy Model](docs/SECURITY.md)
- [Testing & OnePlus 15R Checklist](docs/TESTING.md)
- [Build, Test & CI/CD Guide](BUILD_AND_TEST.md)
- [Development Progress](DEVELOPMENT_PROGRESS.md)
- [TODO](TODO.md)
- [Screenshots Guide (Synthetic Data Only)](screenshots/README.md)

---

## Repository Structure

```text
SmartSMSOrganizer/
├── .github/workflows/          # android-apk.yml & android-release.yml
├── src/
│   ├── app/
│   │   ├── core/               # engines, backup, security, native bridges, services
│   │   ├── data-access/        # SQLite migrations, 12 DAOs, 4 repositories
│   │   ├── features/           # 11 feature areas (14 lazy routes)
│   │   ├── shared/             # reusable UI components & formatters
│   │   └── theme/              # CSS tokens, Light/Dark/System themes
│   └── testing/                # synthetic 10k-SMS generator & Node SQLite driver
├── android/
│   └── app/src/main/
│       ├── java/nativeplugins/ # 8 Kotlin Capacitor plugins + core receivers/workers
│       ├── res/xml/            # data_extraction_rules.xml
│       └── AndroidManifest.xml
├── docs/                       # Architecture, DB, SMS, Backup, Security, Testing
└── screenshots/                # Portfolio screenshot guide (synthetic data only)
```
