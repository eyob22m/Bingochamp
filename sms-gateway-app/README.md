# Bingo Champ Merchant SMS Gateway (Android v1.12)

Native Android app that forwards **Telebirr** and **CBE** credit SMS from the merchant phone to your Bingo Champ backend, and assists with **manual Telebirr withdrawals**.

## Features

### v1.12.0 — High-security deposits + manual withdrawals
- **High-security auto-deposit** — device ID required, SMS replay protection (72h max age), duplicate txn blocking, encrypted config
- **Manual withdrawal workflow** — claim → open TeleBirr → pay → outbound SMS auto-verifies payout
- **Multi-device** — several merchant phones online; per-device claim locks prevent double-pay
- **Multi-SIM** — monitor all SIMs or filter one; heartbeat reports active SIM subscriptions
- **Reliability** — offline retry queue, heartbeat every 2 min, foreground service, boot restart

### v1.6
- **Health banner** — live heartbeat / setup status on Home
- **Hardened SMS parse** — more Telebirr/CBE amount & txn formats
- **Network retry** — OkHttp retry + WorkManager constraints
- **Queue prune** — drop stale retries after 12 attempts / 24h
- **Payout claim expiry** — auto-release stuck TeleBirr claims
- **Redesigned UI** — cyan merchant theme, elevated queue cards

### v1.1
- **QR pairing** from admin (webhook, heartbeat URL, secret, senders)
- **Heartbeat** every ~2 min → admin shows phone online/offline
- **Duplicate txn detection** — skips already-posted transaction IDs
- **Provider toggles** — enable Telebirr and/or CBE independently
- **Multi-SIM filter** — listen on one SIM subscription only

### v1
- SMS listener for Telebirr (`127`) and CBE senders
- POST to `/webhooks/sms/inbound` with secret header
- Offline retry queue (Room + WorkManager)
- Delivery log (last 100)
- Test POST button
- Foreground service + boot restart
- Encrypted config storage

## Build APK (debug)

```powershell
cd admin
node scripts/build-gateway-apk.mjs
```

Or manually:

```powershell
cd sms-gateway-app
.\gradlew.bat assembleDebug
copy app\build\outputs\apk\debug\app-debug.apk ..\admin\public\bingo-champ-gateway.apk
```

APK is served at `https://bingochampgame.lat/admin/bingo-champ-gateway.apk` and via `/webhooks/sms/app/apk`.

## Setup on merchant phone

### Quick (recommended)
1. Install the APK
2. Admin → **SMS Gateway** → **Gateway setup** → **Generate pairing QR**
3. In the app tap **Scan pairing QR**
4. Grant **SMS**, **phone state** (multi-SIM), and **notification** permissions
5. Tap **Disable battery optimization**
6. Toggle Telebirr/CBE as needed, pick SIM if dual-SIM
7. **Save** → **Test POST** → check admin incoming transfers
8. Enable **Gateway** toggle

### Manual
1. Enter webhook URL — e.g. `http://192.168.1.4:3001/webhooks/sms/inbound`
2. Enter heartbeat URL — e.g. `http://192.168.1.4:3001/webhooks/sms/heartbeat`
3. Enter gateway secret — same as `SMS_GATEWAY_SECRET` in backend `.env`

## Backend

Ensure backend has:

```env
SMS_GATEWAY_SECRET=your-secret
```

Admin **SMS Gateway** shows device heartbeats and pairing QR.

## Notes

- Use the phone that receives merchant P2P payments (merchant SIM).
- For production HTTPS, use your public/tunnel URL in pairing **public API base**.
- Some phones (Xiaomi, Huawei) need **autostart** enabled manually in system settings.
