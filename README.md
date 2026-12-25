# TOP LIVE V0.8 — private pilot
This is an additive continuation of V0.7. V0.7's rooms and profiles remain untouched. A new Android application ID and a permanent local signing key keep the earlier debug APK installable alongside this one; do not overwrite the signing key. The managed Neon Auth account remains the same.

## Pilot features
- Email/password, OTP email verification and password reset. V0.8 checks the verified flag in the managed Auth database; V0.7 sign-in settings are not changed except revoke sessions on password reset.
- Age 18+ declaration and rules. Admin code plus authenticated account required for control panel; approve host requests, reject, ban/unban, report resolution. This is attestation, not identity verification.
- Per-room 120 seconds free with server timestamps. Explicit paid-minute confirmation, temporary credit reservation, elapsed connected time, proportional credit refund on leave/timeout, fixed 70:30 settlement, gift 500 test credits. All amounts **simulation only**. No transfer, QRIS, cash or withdrawal of real money.
- Server-owned test wallet and transaction history; manual admin approval of simulated top-up and withdrawal using unique test references.
- Follow, in-app live notices, chat and report/block/kick with safe text rendering.
- WebRTC media directly between devices. Capped at 4 viewers/room and 8 rooms. Video bitrate capped where supported; ICE restart attempted. Optional TURN using coturn REST shared secret and TURN_URLS, signed short-lived credentials. No TURN server configured; SFU/mass audience requires provider and device tests. No recording. Billing is not production-grade DRM on P2P.
- Use on two devices and different networks first. Only users who own their email should register; no money should be transferred. The private test access code remains V0.7's and is not in the repository. The admin code is separate.

## Backend
Main has additive schema backend/003_v08.sql and separate toplive8 function; earlier toplive7 is unchanged. Neon JWT signature and issuer validation; email verification checked in Auth user table; admin hash and tester code in environment. Use a branch to run tests/v08.sql with synthetic fixtures only; never run fixtures on main. Optional TURN_SHARED_SECRET and TURN_URLS must not be committed. 
The 47 sandbox assertions passed for host approval, authorization, 120-second clock, replay-safe simulated gift and minute debits, refund, 70:30, chat/follow, report, ban and top-up. SDK OTP routes (mocked and live validation-only) and UI logic checked. Actual delivery of OTP and real camera/video between phones not verified. Push notifications off-app, real settlement and SFU remain production blockers.
