# TOP LIVE V0.5 LAN Test
This is a small, experimental Android-to-Android WebRTC test, not a public streaming service.
- Install the APK on two Android phones connected to the same trusted Wi-Fi or hotspot.
- On phone A choose Jadi host, set name and price, press Mulai siaran and grant camera and microphone permissions.
- Phone B opens as viewer and discovers active hosts automatically by LAN announcements. If discovery is blocked by the network, enter the IPv4 address and port shown on the host.
- Viewers can watch up to 2 minutes per host session; host tracks elapsed free viewing time per viewer installation. When expired, host pauses camera/audio to that peer. Each one-minute extension requires explicit confirmation and deducts demo credit only. Host 70%, platform 30%. No real money.
- Viewer may request to be co-host, host must approve, and viewer must grant media permissions before streaming back. Up to four viewer connections; one co-host at a time.
- Test with app foreground and trusted local network. Video is peer-to-peer DTLS-SRTP; signaling is unauthenticated on local Wi-Fi. No internet discovery, TURN relay, user accounts, moderation, secure payment ledger or anti-abuse measures. Do not use for public release.
- Different test application ID (id.toplive.app.lan) allows side-by-side install with V0.4 if signing keys differ. Debug signing only.
- CI builds and verifies signed APK artifact TOP_LIVE_V05_LAN_APK. Physical two-device testing remains necessary.
