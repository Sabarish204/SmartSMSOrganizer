# SmartSMS Organizer — Testing & Quality Strategy

## 1. Test Data Policy

- **Automated tests, CI, and screenshots MUST use 100% synthetic SMS data.**
- Never copy real personal SMS messages, OTPs, phone numbers, bank statements, or account numbers into fixtures or test suites.
- A deterministic synthetic dataset generator (`src/testing/synthetic-sms.generator.ts`) will produce realistic Indian/global SMS records across all 12 categories (including bank debit/credit, UPI, OTP, bills, offers, promos, travel PNR, spam, unknown, and ambiguous messages) at scales from 50 to **10,000+ records**.

---

## 2. Test Pyramid & Frameworks

| Layer | Tooling | Scope | Target |
|---|---|---|---|
| Angular Unit & Service Tests | **Vitest** (Angular 21 default) | Classification engine, OTP extractor, transaction parser, search query builder, reminder recurrence, backup serializer/crypto envelope, components & signals | >= 80% coverage on core domain/engine logic |
| Database Integration Tests | Vitest + SQLite in-memory/sql.js | Migrations v1+, CRUD DAOs, repositories, pagination, FTS5 search, duplicate detection (`dedup_hash`), transaction rollback | 100% of DAOs & migrations |
| Backup & Crypto Tests | Vitest (Web Crypto API) | AES-256-GCM round-trip, wrong passphrase rejection, tampered ciphertext rejection, gzip compression, schema validation, deduplicated merge restore | 100% pass, zero plaintext leakage |
| Android Native Unit Tests | **JUnit 4/5 + Robolectric / MockK** (Gradle) | Plugin parameter validation, permission gates, `SmsDeliver` PDU parsing, dual-SIM mapping, `SecureStorage` error handling, `SmsRestore` batching | All 8 plugins covered |
| UI / E2E (Web Shell) | **Playwright** (optional/targeted) | Navigation across 5 tabs, light/dark themes, search filtering, OTP copy UX, dashboard customization, responsive mobile viewport (`412x915`) | Core user journeys |
| Real-Device Validation | **OnePlus 15R** (OxygenOS 16 / Android 16) | APK install, Default SMS role, reading/receiving/sending real SMS, dual SIM, notifications, OTP action, WorkManager reminders, real Google Drive backup/restore, 10k-SMS scroll perf | Full manual sign-off checklist |

---

## 3. Core Functional Test Scenarios

### 3.1 Classification & Smart Organizer
- Banking / Debit / Credit / UPI / Card messages routed accurately.
- OTP messages detected (4–8 digit numeric & alphanumeric formats) without false-matching amounts, dates, or order IDs.
- Promotional & offer keywords classified separately from transactional messages.
- Ambiguous messages (e.g., "You could save ₹5,000 on your next bill") NOT misclassified as real debits.
- Manual user category override persists and beats built-in heuristics.
- Custom user rule (`exact`, `contains`, `prefix`, `regex`) applies with priority ordering.

### 3.2 Transaction Parsing
- Extracts INR (`₹`, `Rs.`, `INR`) and common currencies (`$`, `USD`, `€`) with comma separators and decimals into integer minor units (`amount_minor`).
- Identifies `debit`, `credit`, `refund`, `bill_due`, `balance_info`.
- Extracts bank name, last 4 digits, merchant, UTR/UPI reference, and available balance where present.
- Handles missing fields gracefully (`null`), marks uncertain parses with `is_ambiguous = 1`.
- Never claims bank verification in UI or model.

### 3.3 Backup & Restore
- Encrypt → decrypt round-trip preserves exact SMS body (including Unicode, emojis, multiline).
- Wrong passphrase throws typed `DECRYPTION_FAILED` error without corrupting local DB.
- Single bit flip in ciphertext fails GCM authentication.
- Restoring same backup twice produces `inserted = 0, skipped = N` (idempotent).
- Corrupted/truncated JSON fails schema check cleanly and rolls back.

### 3.4 Performance (10,000+ Synthetic SMS)
- Batch insert 10,000 synthetic messages via transaction batching without OOM.
- Verify inbox pagination query time `< 80 ms`.
- Verify conversation pagination query time `< 50 ms`.
- Verify FTS5 global search `< 60 ms`.
- Verify smooth scrolling at 165 Hz on OnePlus 15R.

---

## 4. Real-Device Test Checklist (OnePlus 15R)

Execute on physical hardware (OnePlus 15R, OxygenOS 16 / Android 16) — **all hardware items below are pending physical device testing** (cannot be executed in the headless Linux build VM):
- [ ] Debug APK installs cleanly via `adb` / direct sideload.
- [ ] Edge-to-edge layout renders properly around punch-hole camera, status bar, and gesture pill (Android 16).
- [ ] Light, Dark, and System themes switch cleanly with accessible contrast.
- [ ] Runtime permissions prompt gracefully and explain why needed; denying optional `READ_CONTACTS` does not crash.
- [ ] Default SMS role dialog opens via `RoleManager.ROLE_SMS` and grants properly.
- [ ] Existing SMS messages import with pagination and accurate timestamps.
- [ ] Incoming SMS arrives while app is foreground, background, and swiped away (killed).
- [ ] Outgoing single-part & multipart SMS send cleanly with sent/delivered status.
- [ ] Dual nano-SIM picker lists both SIMs accurately and sends via chosen SIM.
- [ ] Category-aware notifications appear; "Copy OTP" action copies code without logging it.
- [ ] Reminders fire on time even after screen off / battery optimization guidance.
- [ ] Biometric lock triggers using In-Display Fingerprint; `FLAG_SECURE` blocks screenshots/recents preview.
- [ ] Real Google Drive OAuth login succeeds (`appDataFolder` scope only; requires user's Google Cloud Android OAuth Client ID + signing SHA-1).
- [ ] Real encrypted backup uploads, lists, previews, downloads, decrypts, and restores cleanly (both metadata merge and system SMS restore).
- [ ] Disconnect Google Drive revokes access cleanly.
- [ ] Switching back to Google Messages / OxygenOS Messages works seamlessly without data loss.

---

## 5. Phase 10 Automated Verification Results

Executed in the Ubuntu 24.04.5 LTS build environment (Node `v22.23.5`, OpenJDK `21.0.13`, Android SDK API 36, Gradle `8.14.3`):

| Check | Result | Notes |
|---|---|---|
| ESLint (`npm run lint`) | **Pass** | 0 errors, 0 warnings |
| Angular/Vitest (`npm run test:ci`) | **Pass** | 19/19 test files, 51/51 tests (`22.59s`) |
| 10,000-SMS SQLite + FTS5 benchmark | **Pass** | `1,571 ms` total (insert + triggers + pagination + FTS5 search) |
| Android JUnit (`:app:testDebugUnitTest`) | **Pass** | 5/5 tests (`NativeHelpersTest` 4/4, `ExampleUnitTest` 1/1; 0 failures, 0 errors) |
| Android Lint (`:app:lintDebug`) | **Pass** | 0 errors, 28 warnings (fixed `DataExtractionRules` via `data_extraction_rules.xml`; remaining warnings are locked dependency updates, Capacitor boilerplate resources/icons, and Kotlin `UseKtx` style hints) |
| APK Signature (`apksigner verify`) | **Pass** | APK Signature Scheme v2 verified, 1 signer |
| APK Badging (`aapt2 dump badging`) | **Pass** | `com.smartsms.organizer`, `versionCode=1`, `versionName=1.0`, `minSdkVersion=26`, `targetSdkVersion=36`, `compileSdkVersion=36`, ABIs: `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` |
| Secret & PII scan (`rg`) | **Clean** | 0 hardcoded secrets/tokens/keys (only prose note in `docs/BACKUP_RESTORE.md`) |
| Debug APK | **Built** | `android/app/build/outputs/apk/debug/app-debug.apk` (`14M`, SHA-256 `f0ea91270044774bd0f53fbd5cad52b2cd36d9e4063def6b55c7dca0df164ed5`) |

### Phase 10 Fixes Applied
- Added `android/app/src/main/res/xml/data_extraction_rules.xml` explicitly excluding `root`, `file`, `database`, `sharedpref`, and `external` from Android 12+ `<cloud-backup>` and `<device-transfer>`.
- Updated `android/app/src/main/AndroidManifest.xml` with `android:fullBackupContent="false"` and `android:dataExtractionRules="@xml/data_extraction_rules"` alongside `android:allowBackup="false"`, resolving the Android Lint `DataExtractionRules` warning.

### Known Notes / Deferred Items
- `AppLoggerService` uses a conservative regex (`/message/i`) that also redacts numeric count keys such as `insertedMessages` in dev logs (intentional privacy-first behavior; left conservative).
- Remaining 28 Android Lint warnings are non-blocking: 7 dependency/AGP version notices (kept locked for verified compatibility), 7 Capacitor boilerplate `UnusedResources`, 7 Kotlin `UseKtx` style hints, 2 `ObsoleteSdkInt` (`drawable-v24`/`mipmap-anydpi-v26`), 2 `MonochromeLauncherIcon`, and 3 splash icon hints.
- All **OnePlus 15R real-device** checks (SMS role, send/receive, dual SIM, notifications, biometric unlock, `FLAG_SECURE`, 165 Hz scroll) and **live Google Drive OAuth** tests require physical hardware and the user's own Google Cloud OAuth Client ID.

