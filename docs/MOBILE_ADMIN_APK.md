# Bingo Champ Admin — Android APK

The admin dashboard can be installed on your phone as an Android app (APK).

## Prerequisites (on your PC)

1. **Node.js 18+**
2. **Java JDK 17+** ([Adoptium Temurin](https://adoptium.net/) recommended)
3. **Android SDK** — easiest via [Android Studio](https://developer.android.com/studio) (install SDK + accept licenses)

Set environment variables (Windows example):

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17..."
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:PATH += ";$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\tools"
```

## Build the APK

```powershell
cd admin
npm install
npm run apk:debug
```

Output file:

```
admin/android/app/build/outputs/apk/debug/app-debug.apk
```

Copy this file to your phone and install (enable “Install unknown apps” if prompted).

## First launch on phone

1. Ensure the **backend is running** on your PC (`npm run dev` in `backend/`).
2. Phone and PC must reach each other:
   - **Same Wi‑Fi:** use your PC LAN IP, e.g. `http://192.168.1.10:3001`
   - **Remote:** use your Cloudflare/ngrok HTTPS URL pointing to port 3001
3. On the login screen, enter **Backend server URL**, then email/password.
4. The URL is saved on the device for next time.

Find your PC IP (Windows):

```powershell
ipconfig
```

Look for `IPv4 Address` on your Wi‑Fi adapter.

## Backend note

The backend listens on all interfaces by default. If the phone cannot connect, allow port **3001** in Windows Firewall for private networks.

## Release APK (optional)

For a signed release build you need a keystore and Android Studio. Use `npm run cap:open` to open the project in Android Studio → **Build → Generate Signed Bundle / APK**.
