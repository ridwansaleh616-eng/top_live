# TOP LIVE V0.6 — Internet private test

Android APK test with cloud room discovery and HTTPS signaling (Neon Singapore), and peer-to-peer WebRTC audio/video with STUN. Unlike V0.5, phones can use different internet connections if their networks permit direct WebRTC. Restrictive NAT/firewalls/mobile carriers may require a TURN relay; no TURN/SFU service is configured. Do not interpret a successful build/API test as proven two-device media connectivity.

## Test
1. Install APK on two Android devices. V0.6 has a separate app ID (id.toplive.app.internet); V0.5 remains installed.
2. Enter the private test access code provided by the owner; do not share it publicly. It is stored only locally, not in Git.
3. On host phone, choose Jadi host, set rate, press Mulai siaran, approve camera/microphone permissions.
4. On viewer phone, open the feed; active hosts discovered through HTTPS. Allow several seconds to establish media. On some networks, TURN is necessary. If video fails, try Wi-Fi or another network.
5. Free duration 2 minutes; host pauses outgoing tracks until explicit per-minute approval. Gift and revenue split 70:30 use demo credit only. Co-host needs approval.
6. Keep the app foreground; going to background ends the current media session.

## Backend
- Dedicated Neon TOP LIVE project, no connection to OPTIMA.
- backend/001_schema.sql defines isolated ephemeral rooms, viewer links, authorized signal queue, TTL, acknowledgment and idempotency.
- backend/index.mjs uses injected DATABASE_URL and a write-only TEST_ACCESS_CODE. Never commit credentials. Set/rotate private test code in Functions secrets.
- The APK sends a private test code with each API request plus a random installation token. No public registration, production identity or secure money ledger. No audio/video file stored by backend. 
- Private test limited to 8 rooms with up to four viewers per room; one co-host per host. Room/link TTL 35s; signals TTL 2min, pruned by subsequent requests. Client polling only in foreground. This is not a production security or scale design.
- Production requires account auth, age/access controls, moderation/reports, abuse protection, TURN/SFU, server-authoritative billing, payment integration, release signing and physical-device QA.
