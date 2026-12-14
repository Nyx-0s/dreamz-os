# Dreamz Call Tracker (Android scaffold)

This folder is a **source scaffold** for the official-phone Android app that syncs call logs to Dreamz OS.

## Status
- CRM-side APIs are ready in Dreamz OS (`/api/calls/ingest`, `/api/calls/ingest/recording`, device registration in `/calls`).
- This Android project is **not compiled in this environment** (no Android SDK/Gradle/Java installed here). Build it in Android Studio.

## What it should do
- Runs on company-official Android phone.
- Reads call log entries (number, contact name if available, date/time, duration, type).
- Sends new/updated entries to Dreamz OS ingest API with device token.
- (Optional) upload recordings if device/policy allows. **Auto call recording is restricted on modern Android**; treat as optional and policy-approved.

## Build
1. Open `android-call-tracker/` in Android Studio (Giraffe+).
2. Set SDK/JDK, Gradle sync.
3. Update `BuildConfig` / constants: `BASE_URL=https://os.dreamzpower.com`, `DEVICE_TOKEN=<token from Dreamz OS /calls page>`.
4. Build signed APK / internal distribution.

## Permissions (expected)
- READ_CALL_LOG
- READ_PHONE_STATE
- READ_CONTACTS (for name lookup)
- POST_NOTIFICATIONS (Android 13+)
- INTERNET

## Security / policy
- Install only on official company devices with employee consent/policy.
- Device token is per-employee device; revoke from Dreamz OS when device changes.
- Do not use unofficial WhatsApp automation. This is call-log sync only.
