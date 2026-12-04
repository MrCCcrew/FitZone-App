# FitZone courier — Android app

A thin Android shell (Capacitor) around https://fitzoneland.com/courier. Everything the courier sees comes
from the website, so screens and logic change with a normal site deploy — no new app needed.
The app only adds what a browser can't do: location while the screen is off (a foreground service with a
"available for delivery" notification) and new-order notifications through Firebase.

- Package: `com.fitzoneland.courier` (Firebase project `fitzone-8c275`, `android/app/google-services.json`).
- Built by GitHub Actions: `.github/workflows/courier-android.yml` → artifact `fitzone-courier-apk`.
- Signing: repository secrets `COURIER_KEYSTORE_B64`, `COURIER_KEYSTORE_PASSWORD`, `COURIER_KEY_ALIAS`,
  `COURIER_KEY_PASSWORD`. Keep the keystore file and its password safe: without the same key, a new APK
  can't be installed over the old one.
