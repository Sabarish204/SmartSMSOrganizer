# SmartSMS Organizer — Google Drive Backup & Restore Architecture

## 1. Design Goals

1. **Real Google Drive Integration** — no simulated backup flows.
2. **Minimal Privilege** — exclusively uses the `https://www.googleapis.com/auth/drive.appdata` scope (private, hidden app-data folder; the app cannot read any other Drive files).
3. **End-to-End Client-Side Encryption** — all backup archives are encrypted **on device** with `AES-256-GCM` before leaving the phone. Google Drive never sees plaintext SMS, contacts, OTPs, or transactions.
4. **No Hardcoded Secrets** — no client secrets, API keys, refresh tokens, or encryption keys committed to source or embedded in backup files.
5. **Non-Destructive Restore** — preview, explicit confirmation, duplicate detection via `dedup_hash`, and separation of app metadata restore from Android System SMS Provider restore.

---

## 2. Google OAuth 2.0 Architecture

### Flow (Android Native — Public Client, No Client Secret)
- Uses **Google Identity / AndroidX Credential Manager + `AuthorizationClient`** (Play Services Auth) on Android.
- OAuth 2.0 client type in Google Cloud Console: **Android** (bound to package name `com.smartsms.organizer` + SHA-1 signing certificate fingerprint — separate entries for debug and release keystores).
- Zero `client_secret` is required for native Android OAuth clients.
- Requested scopes:
  - `openid`, `email` (optional display of connected account email in Settings)
  - `https://www.googleapis.com/auth/drive.appdata`
- **Token Storage:** Access token / expiry / account metadata stored exclusively in `SecureStoragePlugin` (Android Keystore AES-256-GCM encrypted preferences). Never stored in `localStorage`, SQLite plaintext, or logs.
- **Disconnect:** Revokes authorization token locally (and calls Google token revocation endpoint best-effort), deletes stored token from `SecureStoragePlugin`, and cancels scheduled WorkManager backup jobs.

### Required External Setup (Documented for User in Phase 7)
1. Create a Google Cloud Project (personal account).
2. Enable **Google Drive API**.
3. Configure **OAuth Consent Screen** (External → Testing mode with own Gmail added as test user — no Google verification needed for personal APK use).
4. Create **Android OAuth 2.0 Client ID** with `com.smartsms.organizer` and SHA-1 from debug/release keystore.
5. Supply non-secret runtime config via gitignored environment file / GitHub Secrets if needed (never commit personal IDs before public portfolio release).

---

## 3. Backup Archive Format & Payload

### Filename Convention (in `appDataFolder`)
```text
smartsms_backup_v{SCHEMA_VER}_{YYYYMMDD_HHmmssZ}_{BACKUP_ID_SHORT}.enc
```

### Drive `appProperties` (Unencrypted Metadata Only — Zero Content)
Stored on the Drive file object so backup listing works **without** downloading or decrypting every file:
- `schemaVersion`: e.g. `"1"`
- `appVersion`: e.g. `"0.1.0"`
- `backupType`: `"manual" | "daily" | "weekly"`
- `createdAtMs`: epoch ms string
- `messageCount`: integer string
- `plainSizeBytes`: integer string
- `keyId`: 16-hex-char SHA-256 fingerprint of the derived/master key verifier (NOT the key)
- `sha256Ciphertext`: integrity hash

### Plaintext JSON Payload (before gzip + encryption)
```json
{
  "formatVersion": 1,
  "schemaVersion": 1,
  "appVersion": "0.1.0",
  "createdAtMs": 1798397142000,
  "deviceLabel": "OnePlus 15R",
  "data": {
    "messages": [],
    "conversations": [],
    "starredMessages": [],
    "categories": [],
    "classificationRules": [],
    "reminders": [],
    "blockedSenders": [],
    "transactions": [],
    "preferences": []
  }
}
```
> **Omitted intentionally:** transient caches, `sms_fts` index (rebuilt locally after restore), `search_history` (optional toggle, off by default), OAuth tokens, and encryption keys.

---

## 4. Encryption & Key Management (`AES-256-GCM`)

### Binary Envelope Format (`.enc`)
```text
[ 4 bytes ] Magic header: "SSMS"
[ 1 byte  ] Envelope version: 0x01
[ 1 byte  ] KDF ID: 0x01 = PBKDF2-HMAC-SHA256
[ 4 bytes ] KDF iterations (uint32 BE, e.g., 210000)
[ 32 bytes] Random salt (CSPRNG)
[ 12 bytes] Random AES-GCM IV/nonce (CSPRNG)
[ N bytes ] AES-256-GCM ciphertext (gzipped JSON payload)
[ 16 bytes] GCM authentication tag (appended by cipher)
```
Total overhead: 60 bytes + gzip compression (typically 70–80% smaller than raw JSON).

### Key Strategy: User Backup Passphrase (Recommended Primary)
- Why NOT rely solely on Android Keystore? **Hardware Keystore keys are non-exportable and destroyed when a phone is lost, reset, or upgraded.** A backup encrypted only with a device-bound Keystore key would be **unrecoverable on a new phone**.
- Therefore:
  1. On backup setup, the user creates a strong **Backup Passphrase** (stored **never** in the backup file or Drive).
  2. The passphrase derives a 256-bit `AES-GCM` key via `PBKDF2-HMAC-SHA256` (210,000+ iterations, unique random 32-byte salt per backup).
  3. Optionally, for **automated unattended scheduled backups**, the user can opt in to caching the passphrase-derived backup key *locally* inside Android Keystore (`SecureStoragePlugin`, hardware-backed) — still zero-knowledge to Google Drive.
  4. `keyId` = first 8 bytes of `SHA-256(key || "smartsms-key-id")` lets the restore UI immediately warn on wrong passphrase before failing GCM tag verification.

> **IMPORTANT — Key Loss Warning (surfaced in UI):**
> There is no password recovery server. If you forget your Backup Passphrase **and** lose the device where the local Keystore-cached key resides, encrypted backups in Google Drive **cannot be decrypted or recovered** by anyone (including the developer or Google).

---

## 5. Automated Scheduling & Reliability

- **Frequencies:** Manual, Daily, Weekly (user selectable).
- **Network Constraint:** Wi-Fi-only toggle (default: **ON**) enforced via WorkManager `NetworkType.UNMETERED`.
- **Battery Constraint:** `setRequiresBatteryNotLow(true)`.
- **Retry Policy:** Exponential backoff (initial 30 s, max 3 retries) on transient network/5xx errors; surfaces actionable status in Backup History.
- **Chunked / Resumable Upload:** Uses Google Drive `uploadType=resumable` for archives > 1 MB so large inboxes (10,000–50,000 SMS) survive transient drops cleanly.
- **History & Retention:** Local `backup_metadata` tracks every attempt (`in_progress`, `success`, `failed`), timestamp, size, message count, SHA-256, and sanitized error message. Optional Drive retention setting (e.g. keep last 5/10 backups) with user confirmation for manual deletion.

---

## 6. Restore Pipeline (Safe & Non-Destructive)

1. **List Backups:** Query Drive `appDataFolder` (`fields=files(id,name,size,createdTime,appProperties)`).
2. **Select & Preview:** Display date, version, size, message count, and key fingerprint match.
3. **Passphrase Input & Confirmation:** Explain merge strategy clearly; user confirms explicitly (two options):
   - **App Database + Metadata Merge (always available):** Restores SMS, categories, rules, stars, transactions, reminders, blocked senders, and preferences into local SQLite using `INSERT OR IGNORE` on `dedup_hash`.
   - **Also Restore to Android System SMS Database (requires Default SMS App role):** Calls `SmsRestorePlugin.restoreBatch()` in chunks of 200 messages, skipping existing system SMS duplicates.
4. **Download & Verify:** Stream archive → verify `sha256Ciphertext` → parse envelope header → derive key → AES-256-GCM decrypt (fails immediately if tampered or wrong passphrase) → gunzip → validate JSON schema version.
5. **Apply in Batches:** Run SQLite transactions in chunks of 500 records to prevent ANR/memory spikes; update progress bar.
6. **Rebuild Derived State:** Rebuild `sms_fts` index, recalculate conversation `unread_count` / `message_count` / `last_message_at`, and optionally reschedule active `reminders` with `NotificationPlugin`.
7. **Restore Summary:** Report exact counts: `inserted`, `skipped (duplicates)`, `failed`, `system SMS restored`, and verification status.

Never silently overwrite or delete existing local SMS records during restore.
