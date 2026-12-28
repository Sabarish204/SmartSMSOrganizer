# SmartSMS Organizer — Security & Privacy Architecture

## 1. Core Privacy Principle

SmartSMS Organizer is **strictly privacy-first and offline-first**:
- **Zero external backend server.**
- **Zero external AI / LLM API calls** with SMS content.
- **Zero analytics, crash-reporting, or telemetry SDKs** that touch SMS bodies, sender numbers, OTPs, or financial figures.
- Network traffic is strictly limited to **user-initiated or user-scheduled encrypted Google Drive backup/restore**.

---

## 2. Data Residency Matrix

| Data Category | Stored Locally (SQLite / Keystore) | Uploaded to Google Drive `appDataFolder` | Logged to Logcat / Console |
|---|---|---|---|
| SMS message bodies | Yes (SQLite) | Yes (**AES-256-GCM encrypted only**) | **NEVER** |
| OTP codes | Yes (SQLite, optional auto-cleanup) | Only inside encrypted SMS archive (user-controlled) | **NEVER** |
| Financial amounts / merchants / ref nos | Yes (SQLite) | Yes (**AES-256-GCM encrypted only**) | **NEVER** |
| Contact names / phone numbers | Yes (SQLite) | Yes (**AES-256-GCM encrypted only**) | **NEVER** |
| Custom rules / reminders / prefs / blocked | Yes (SQLite) | Yes (**AES-256-GCM encrypted only**) | Metadata counts only |
| OAuth access tokens | Yes (**Android Keystore encrypted**) | **NEVER** | **NEVER** |
| Backup encryption passphrase / key | Optional derived key in **Android Keystore** | **NEVER** | **NEVER** |
| Unencrypted Drive `appProperties` | N/A | Only version, timestamp, size, count, `keyId` fingerprint | Counts only |

---

## 3. Threat Model & Mitigations

| Threat | Mitigation |
|---|---|
| Unauthorized device access | Optional `BiometricPrompt` lock (Fingerprint / Class 3 Strong Biometric) + immediate lock on background timeout; `FLAG_SECURE` option to hide app switcher preview & block screenshots |
| SMS / OTP leakage via notifications | Option to mask SMS & OTP text on lock screen (`VISIBILITY_PRIVATE`) |
| Sensitive data in logs / crash dumps | Centralized `AppLogger` utility that strips/forbids message bodies, OTPs, amounts, tokens, and keys; production builds suppress verbose logs |
| SQL injection | 100% parameterized queries (`?` bound params) in DAO layer |
| Malicious SMS content / XSS in WebView | Angular template escaping by default; **never** use `bypassSecurityTrustHtml` or `[innerHTML]` on SMS body content; strict URL scheme validation (`https://` only) when tapping detected links |
| Compromise of Google Drive account | All backups encrypted client-side with `AES-256-GCM` + `PBKDF2-HMAC-SHA256` (210,000 iterations, random salt & IV) |
| Tampered backup archive | GCM 16-byte authentication tag + SHA-256 ciphertext check rejects modified bytes before DB writes |
| OAuth token theft from app storage | Stored strictly via `SecureStoragePlugin` backed by `AndroidKeyStore` hardware key |
| Over-privileged APK | Least-privilege Android manifest permissions; no location, camera, call log, or microphone permissions |
| Secret leakage in GitHub / CI logs | `.gitignore` blocks keystores, `.env`, `google-services.json`, and local configs; release signing uses GitHub Secrets only; CI never echoes secrets |
| ReDoS from user-defined regex rules | Validate user regex patterns with safe length/backtracking checks and wrap execution in defensive error handling |

---

## 4. Android Security Configuration

- `android:allowBackup="false"` in `AndroidManifest.xml` (prevent unintended unencrypted Google Auto Backup of SQLite DB containing SMS/OTPs — all cloud backups go through our encrypted Drive backup pipeline instead!).
- `android:usesCleartextTraffic="false"` (TLS-only network connections).
- `FLAG_SECURE` toggle in Privacy Settings (disables screenshots & recents thumbnail when enabled).
- Biometric authentication via AndroidX `BiometricPrompt` (`BIOMETRIC_STRONG | DEVICE_CREDENTIAL` fallback configurable).
- All sensitive strings handled safely in memory; clear passphrase input buffers/signals immediately after key derivation.

---

## 5. User Privacy Controls (Settings → Privacy)

- App Lock (Biometric / Device Credential) + auto-lock delay (Immediate, 1 min, 5 min, 15 min).
- Hide message preview / OTP value on lock screen notifications.
- Block screenshots (`FLAG_SECURE`).
- OTP Auto-Cleanup (OFF by default — explicit opt-in with retention period e.g. 24 h / 7 d / 30 d; never deletes automatically without user enabling it).
- Disconnect Google Drive (clears tokens & stops scheduled backups).
- Delete individual or all cloud backups from `appDataFolder`.
- Clear search history & clear local cache.
- Export diagnostics **summary** (versions & counts only, zero message content).

---

## 6. Portfolio Public-Release Sanitization Checklist (Phase 12)

Before flipping the repository from private to public:
- [ ] Verify zero `.jks` / `.keystore` / `.p12` / `.env` files in git history.
- [ ] Verify zero personal phone numbers, SMS samples, Gmail addresses, or OAuth client IDs in code, tests, docs, or screenshots.
- [ ] Verify all test fixtures and screenshots use 100% synthetic data.
- [ ] Review `.github/workflows/*.yml` to confirm secrets are referenced only via `${{ secrets.* }}`.
- [ ] Run automated secret scan (`gitleaks` or equivalent) over full commit history.
