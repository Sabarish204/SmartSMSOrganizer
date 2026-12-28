# Build & Test Guide — SmartSMS Organizer

## Prerequisites

- **Node.js:** 22.12+ (verified on `v22.23.5`)
- **JDK:** OpenJDK 21 (verified on `21.0.13`)
- **Android SDK:** API 36 installed (`ANDROID_HOME=/opt/android-sdk`)

## Frontend Commands

```bash
# Install dependencies (reproducible)
npm ci

# Lint (ESLint flat config + Angular accessibility rules)
npm run lint

# Unit tests (Vitest via Angular 21 builder)
npm run test:ci

# Production web build
npm run build
```

## Android / Capacitor Commands

```bash
# Sync built web assets + plugins into android/
npx cap sync android

# Build Debug APK using Gradle Wrapper
./android/gradlew -p android assembleDebug
```

Expected APK output:
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

## Install on OnePlus 15R

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```
Or copy `app-debug.apk` directly onto the device and install via Files (enable *Install unknown apps* once).

## GitHub Actions CI/CD

### Debug APK Workflow (`.github/workflows/android-apk.yml`)
- **Triggers:** Push to `main` / `develop`, pull requests to `main`, and manual `workflow_dispatch`.
- **Pipeline:** Node 22 LTS + JDK 21 (Temurin) + Gradle caching → `npm ci` → `npm run lint` → `npm run test:ci` → `npm run build` → `npx cap sync android` → `:app:testDebugUnitTest :app:lintDebug` → `:app:assembleDebug` → `apksigner verify` + `aapt2 dump badging`.
- **Artifacts:**
  - `SMS-Organizer-Debug-APK` (`android/app/build/outputs/apk/debug/app-debug.apk`, **14-day retention**)
  - `SMS-Organizer-Build-Reports` (`build-report.txt`, Android Lint HTML/XML, JUnit XML, **14-day retention**)
- **Permissions:** Least-privilege `contents: read`. No secrets required.

### Signed Release APK Workflow (`.github/workflows/android-release.yml`)
- **Triggers:** Version tags (`v*`) or manual `workflow_dispatch`.
- **Artifacts:** `SMS-Organizer-Signed-Release-APK` (`app-release.apk` + `SHA256SUMS.txt`, **30-day retention**). Tag pushes (`v*`) also create a GitHub Release automatically.
- **Required GitHub Repository Secrets** (*Settings → Secrets and variables → Actions*):

| Secret Name | Description |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded contents of your personal `.jks` / `.keystore` file |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore store password |
| `ANDROID_KEY_ALIAS` | Key alias inside the keystore |
| `ANDROID_KEY_PASSWORD` | Key password for that alias |

Generate a personal release keystore locally (keep it backed up safely — losing it prevents in-place APK upgrades on your OnePlus 15R and breaks Google Drive OAuth SHA-1 matching):

```bash
keytool -genkeypair -v -keystore smartsms-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias smartsms

# Print SHA-1 (needed for Google Cloud Android OAuth Client ID)
keytool -list -v -keystore smartsms-release.jks -alias smartsms

# Base64-encode for ANDROID_KEYSTORE_BASE64 (Linux)
base64 -w 0 smartsms-release.jks
```

> **PKCS12 Note (JDK 21):** Default PKCS12 keystores expect `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` to match.
>
> **Security:** Never commit `*.jks`, `*.keystore`, or `key.properties` (already listed in `.gitignore`). The release workflow decodes the keystore only to `${{ runner.temp }}` with `chmod 600` and deletes it in an `if: always()` cleanup step.

## Current Phase Status

- **Phases 0–10:** Complete & verified (ESLint 0/0, Vitest 19/19 files / 51/51 tests, JUnit 5/5, Android Lint 0 errors / 28 non-blocking warnings, `apksigner` v2 verified Debug APK).
- **Phase 11:** GitHub Actions CI/CD workflows created (`.github/workflows/android-apk.yml` and `.github/workflows/android-release.yml`) with env-driven release signing in `android/app/build.gradle`. Live workflow execution on GitHub requires pushing to a connected GitHub repository.

