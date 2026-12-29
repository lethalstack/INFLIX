# INFLIX first Play release review

**Hold submission.** Local changes only. No upload, key creation, deployment or Console edits. This review supersedes the implementation status in PLAY-STORE-PLAN.md. Keep the earlier device test notes as history.

## Accounts and public pages

- The intended [deletion page](https://www.inflix.live/delete-account) is a new web route and Vercel rewrite. Publish and verify it signed out, signed in, with Google login and with password login before entering it in Play Console. Settings → Log out → Delete account opens a confirmation before navigating. Logging out alone never deletes data.
- The page requires DELETE, a final confirmation naming the account, a matching active cookie session created within ten minutes and a permitted origin. The server checks the session again in the write transaction. A stale or repeated request fails closed. Hard deletion cascades through auth identities, sessions, tokens, World relationships and associated threads, SQL AI records, email jobs and preferences, engagement history, blocks and notification records. Push jobs and devices tied to sessions are deleted explicitly. Feedback email fields matching the account are cleared. Text supplied inside support tickets can still contain identifiers.
- New signed-in private IZO turns have separate storage per account, participant and room. A durable cleanup queue records private conversation and attachment deletion work in the same transaction. Immediate cleanup and scheduled retries depend on the correct Redis and Blob stores and authenticated cleanup jobs. Verify the World cron secret, AI sweeper, room cleanup and deletion_work backlog after rollout. Test a real disposable account against staging including a storage failure. Do not use real customer data. Prior participant-only histories cannot safely be attributed retroactively. They are separate from the new signed-in history. Account deletion does not end independent guest room membership or erase other participants’ copies.
- Shared room files use public Vercel Blob links. Removal or room closure triggers deletion, with a daily sweep for files over 24 hours old. Shared room messages, playback and shared AI remain room-scoped. Confirm actual retention for active rooms, provider logs, support mailboxes, backups and any legal holds before submission. No verified maximum exists here for these external systems. Account-linked private cleanup is asynchronous. The 90-day in-app safety evidence window plus next cleanup is a proposed product choice requiring owner approval.
- Public GET checks returned HTTP 200 for [privacy](https://www.inflix.live/privacy), [child safety](https://www.inflix.live/child-safety), [copyright](https://www.inflix.live/copyright) and [Digital Asset Links](https://www.inflix.live/.well-known/assetlinks.json). Existing SPA routing can return 200 for a shell. These checks do not verify publication of new content. Legal pages now link to [Contact us](https://www.inflix.live/contact). [Account deletion policy](https://support.google.com/googleplay/android-developer/answer/13327111) and [User Data](https://support.google.com/googleplay/android-developer/answer/10144311).

## Safety operations

- Adult providers, confirmation bypass, explicit embeds and poster extraction were removed globally. Server admission rejects known sources, including common encoded links. Ordinary playback, local sharing and supported providers remain. This does not classify every external redirect, image, user file, live stream or new domain. Assess remaining direct media, third-party embeds, profile links and legacy queues before distribution. [Inappropriate content](https://support.google.com/googleplay/android-developer/answer/9878810).
- World enforces acceptance before profile edits, posts and private sending. Reports capture stored evidence and blocking cancels pending requests, ends active connections and filters discovery and invitations. Blocks apply to World identities. Guest rooms use independent participant credentials. Confirm guest-room moderation, safety controls for other uploads, age eligibility, evasion response and coverage of public user content. [UGC policy](https://support.google.com/googleplay/android-developer/answer/9876937).
- IZO uses safety instructions for text and vision, input and output checks, and visible-response reporting through room authorization. Reports use stored assistant content rather than client-supplied quotes. Keywords and provider instructions can miss obfuscated, multilingual or visual harm. Streaming checks cannot retract already delivered text. Verify provider safety configurations, image screening and adversarial cases before launch. [AI-generated content](https://support.google.com/googleplay/android-developer/answer/13985936).
- Assign trained reviewers to monitor the existing feedback table. From a protected operator environment with database access use `node scripts/moderate.mjs queue`, then `review REPORT_ID` with the same command prefix. Treat reports as untrusted, verify evidence against actual records and avoid copying sensitive material into logs. Prioritize child safety, imminent harm and legal notices. Document actions in the restricted case process. Commands are `close POST_ID`, `remove MESSAGE_ID`, `suspend ACCOUNT_ID`, `restore ACCOUNT_ID`, and `resolve REPORT_ID`. Suspension removes World profile visibility, disables connections and restricts World access while preserving deletion access. Restoration permits future use without republishing content. Confirm affected rows before resolving. Review IZO failures for prompt, filter and provider changes. In-app reports have no automatic email alert. Check the queue regularly and provide appeals via Contact.
- Confirm a named child-safety contact and monitored escalation channel, implement required reporting to NCMEC or the applicable regional authority and verify submitted reports actually reach staff. No contact identity was invented. Never request abusive images from reporters. [Child safety standards](https://support.google.com/googleplay/android-developer/answer/14747720).
- Existing copyright complaint form uses the feedback backend. Confirm rights to store artwork and promotional media, provider embed terms and screening rights. Assign a reviewer to validate notices, disable access, remove infringing stored files and handle repeat violations and appeals. A rights statement alone does not establish authorization. [Intellectual property](https://support.google.com/googleplay/android-developer/answer/9888072).

## Data Safety worksheet

Treat as a draft for the whole hosted TWA. Confirm actual production providers and agreements against [Google’s form definitions](https://support.google.com/googleplay/android-developer/answer/10787469). Include off-device processing even if ephemeral. Only claim the ephemeral exception for real-time memory-only processing. Service providers acting solely on instructions and specific user-initiated transfers with expected recipients may qualify for sharing exemptions. Verify each individually. Optional features can still require disclosure.

| Data | Collection and purpose | Recipients to assess |
|---|---|---|
| Display name, email, IDs, Google identity, profile photo, credentials and session identifiers | Guest room identity needed for rooms. Account optional overall, required for World. Authentication, security, account management | Google Sign-In, hosting, Turso, Resend, room participants for public profile fields |
| Country, interests, languages, social links, availability, connection graph | Optional profile and discovery, personalization. Review approximate location for country and IP use, and Contacts for connection lists | World viewers, database and hosting |
| Messages, invitations, posts, support forms, reports, search terms | Optional feature use, communication, moderation, abuse prevention and support | Selected members, reviewers, Redis, Turso, Resend, IMDb poster lookup |
| Prompts, AI answers, context, images and search queries | Optional AI assistance and history | Vercel Blob, Redis, Groq, Cloudflare, OpenRouter and downstream models, Tavily, Room AI participants |
| Photos, video, audio, screen contents, files, playback URLs | Optional calls and playback. Public uploads persist beyond immediate processing | Peers, Vercel Blob, media providers, Google STUN and configured TURN services |
| Device or other IDs, push endpoints, time zone, network addresses, app interactions, diagnostics | Core technical delivery, analytics, security and rate limiting. Optional alerts, reminders and marketing emails | Vercel Analytics, Railway, push providers, hosting and email provider |

Production uses HTTPS, secure browser connections and WebRTC media transports. Verify TLS on all deployed storage, Redis, analytics and relay paths before attesting to encryption in transit. Direct user-entered HTTP media links are still accepted. No blanket encryption or no-sharing declaration is justified. Check email promotions and push marketing under advertising/marketing, communications and user choice. Review identity provider retention, support forwarding and all SDK behavior. No precise GPS permission was found.

## Android and Console

Existing Bubblewrap TWA live.inflix.app launches https://www.inflix.live/ with minimum SDK 24, target and compile SDK 36, version 1.0.0 (1), Gradle 8.11.1. The current [target API requirement](https://support.google.com/googleplay/android-developer/answer/11926878) is API 36 for standard new apps. Release manifest processing passed offline. Notification permission supports TWA delegation. The other merged permission is the app-scoped AndroidX dynamic receiver permission. Camera and microphone are browser-mediated. No additional Android runtime permissions were added.

The published association matched the local file and its only fingerprint matches the existing debug APK. Confirm Play App Signing in Console and add the Play app-signing SHA-256 fingerprint. Review whether debug trust belongs on the production domain. The upload key authenticates submissions and does not establish the identity installed from Play.

No release keystore or upload credentials were available. The configured development keystore is missing. No AAB was created or validated. Use the existing authorized upload key via secure environment variables INFLIX_UPLOAD_STORE (absolute path), INFLIX_UPLOAD_ALIAS, INFLIX_UPLOAD_STORE_PASSWORD and INFLIX_UPLOAD_KEY_PASSWORD. Never place values in source or command history. After verifying the certificate, run `./gradlew :app:bundleRelease` from android. Expected output is android/app/build/outputs/bundle/release/app-release.aab. Validate with bundletool, verify the JAR signature and signer, then test a Play-installed internal release including domain verification, authentication, permissions, Android Back, blocking, deletion and synchronization.

Confirm package ownership and unused version code, developer verification, testing-track eligibility, audience and age restrictions, content rating, ads declaration, reviewer access and test credentials, Data Safety, child safety declaration and contact, deletion and privacy URLs, store listing rights and app signing. No Console access or production changes were used.

## Repository and validation

Migration 015_safety.sql adds blocks, terms, World suspensions, private ownership and deletion work. Keep the existing pending 014_push_time_zones.sql before it. Verify migration execution and foreign keys on staging. The following inventory includes pre-existing notification work retained in this checkout.

- android/app/build.gradle
- backend/src/ai/chat.js
- backend/src/ai/prompts.js
- backend/src/ai/routes.js
- backend/src/auth/delete.js
- backend/src/auth/http.js
- backend/src/database/migrations/014_push_time_zones.sql
- backend/src/database/migrations/015_safety.sql
- backend/src/engagement/worker.js
- backend/src/push.js
- backend/src/pushEngagement.js
- backend/src/queuePoster.js
- backend/src/redisRooms.js
- backend/src/rooms.js
- backend/src/safety.js
- backend/src/world/http.js
- backend/src/world/moderation.js
- backend/src/world/posters.js
- backend/src/world/service.js
- frontend/child-safety.html
- frontend/src/Alerts.tsx
- frontend/src/DeleteAccount.tsx
- frontend/src/DeleteOption.css
- frontend/src/DeleteOption.tsx
- frontend/src/InflixAI.tsx
- frontend/src/LegalPage.tsx
- frontend/src/MobileHome.tsx
- frontend/src/Player.tsx
- frontend/src/RoomAppearance.tsx
- frontend/src/SiteHeader.css
- frontend/src/SiteHeader.tsx
- frontend/src/WatchRoom.tsx
- frontend/src/embeds.ts
- frontend/src/siteScroll.ts
- frontend/src/styles.css
- frontend/src/world/WorldSpace.tsx
- scripts/moderate.mjs
- tests/browser/embeds.spec.ts
- tests/browser/footer-dock.spec.ts
- tests/browser/release.spec.ts
- tests/browser/room-account.spec.ts
- tests/browser/world-pair.spec.ts
- tests/engagement.test.js
- tests/push-engagement.test.js
- tests/push.test.js
- tests/queuePoster.test.js
- tests/release-safety.test.js
- tests/rooms.test.js
- tests/world.test.js
- vercel.json

- docs/PLAY-RELEASE-REVIEW.md

All 493 tests in npm test passed. The production TypeScript and Vite build passed with a large HLS chunk warning. Nine targeted Chromium cases passed across mobile and desktop for blocked sources, public navigation, deletion confirmation, logout and the two-person World flow with notification persistence. Browser deletion requests were mocked. Server deletion was tested against temporary local libSQL with a simulated cleanup failure and retry. The complete separate Playwright catalogue, live provider tests, Android device retest and signed bundle verification remain outstanding. Gradle reported existing deprecations.
