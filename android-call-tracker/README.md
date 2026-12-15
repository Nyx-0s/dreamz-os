# Dreamz Call Tracker (Android source)

This folder is the **Android source project** for the official-phone app that syncs call logs to Dreamz OS.

## What it does now (source)
- Settings screen: server URL + device token (saved on device).
- Manual **Sync now** button.
- **Periodic background sync** every 15 minutes via WorkManager (after first sync/permission grant).
- Reads call log: number, contact name (cached), date/time, duration, type.
- Sends to Dreamz OS: `POST /api/calls/ingest` with `Authorization: Bearer <device-token>`.
- No call recording (as requested).

## Not done here
- **No compiled APK in this environment** (no Android SDK/JDK/Gradle installed).
- No Play Store packaging/signing here.
- Background sync behavior depends on OEM battery restrictions; test on target devices.

## Build APK
1. Open `android-call-tracker/` in Android Studio.
2. Let Gradle sync (internet required).
3. Set server URL/token in app (or BuildConfig defaults).
4. Build > Build Bundle(s) / APK(s) > Build APK(s).
5. Install on official phone, grant Call Log/Contacts/Phone permissions.

## CRM side (ready)
- Register device in Dreamz OS `/calls` page -> copy token once.
- Dashboard/Calls page shows employee name, call count, duration, last/number/contact.
