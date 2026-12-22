# TOP LIVE V0.7 — Account private test

Android private test: managed Neon Auth email/password account, login/logout, persistent profile (display name, bio, default rate), password change, authenticated room discovery and signaling. V0.7 uses a separate application ID (id.toplive.app.accounts); old APK versions remain installed and their rooms are isolated.

## Test
1. Install V0.7 on two Android phones, enter the existing private tester access code, then register one account for each phone using different email addresses (minimum 8-character password). Do not share this test code publicly.
2. On host phone choose Jadi host; choose a rate and start broadcasting after granting camera and microphone permissions.
3. Viewer automatically discovers and joins the first available V0.7 room. Other active rooms can be selected or swiped through.
4. Free viewing for 120 seconds, then explicit approval for each extra minute, simulated gift, 70:30 host/platform split. Co-host requires approval.
5. Profile is editable and stored in the database. Change password from profile. Logout disables local room access and attempts to revoke the managed session. Keep app in foreground; leaving the app ends the current media session.

## Backend and build
- Dedicated TOP LIVE Neon project, no connection to OPTIMA. V0.7 profile/room/link/message tables and dispatch are in 002_accounts.sql. The older 001_schema.sql is retained for history.
- Function verifies managed Auth JWT signature, issuer, audience, expiry and private access code. Public room metadata does not contain email or password. Never commit credentials.
- Native Android WebView allows only app assets and required HTTPS auth/signaling endpoints. Uses official Neon Auth browser SDK bundled at build time via npm ci and esbuild.
- P2P WebRTC audio/video with STUN; no TURN/SFU, so media may fail on restrictive mobile networks. The backend does not store audio/video.
- Existing limits: 8 rooms, 4 viewers per room, 1 co-host. Closed test only: email verification and production password recovery not configured; no production abuse/moderation or age controls yet. Demo balance is not real money and is not a central authoritative ledger.
- Github Actions builds and verifies debug-signed APK. Device-level camera/video and login on Android must be tested separately; production requires those tests, TURN/SFU, moderation, real payments and server-authoritative ledger, verified email and recovery, and release signing.
