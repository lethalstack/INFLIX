# INFLIX owner dashboard

## Activate when ready

1. Add admin.inflix.live to the existing Vercel project. Apply the DNS record Vercel supplies and verify HTTPS. In Google Cloud, add https://admin.inflix.live to the authorized JavaScript origins of the existing web OAuth client. Keep the existing origins.
2. Verify production GOOGLE_CLIENT_ID and AUTH_TOKEN_PEPPER (at least 32 bytes) are available on Vercel. Confirm Vercel and Railway use the same official Turso database and matching token pepper for visit attribution. Do not rotate working secrets or point development at production.
3. Generate one private authenticator seed on your Mac from the project directory after dependencies are installed. Disable clipboard history and sharing first. The following command places the seed on your clipboard without printing it.

```sh
node --input-type=module -e "import {Secret} from 'otpauth';process.stdout.write(new Secret({size:20}).base32)" | pbcopy
```

4. Save the seed in a secure recovery vault. Add it manually in your authenticator as INFLIX Admin, time based, SHA-1, six digits, 30 seconds. Paste the same 32-character seed into the sensitive Vercel Production variable ADMIN_TOTP_SECRET. Never use a VITE_ prefix for this secret. Clear the clipboard with `pbcopy < /dev/null`.
5. Enable ADMIN_METRICS_ENABLED=true on Railway and Vercel production. Set VITE_ADMIN_METRICS=true on Vercel for the frontend build. These flags add recurring database writes and requests. Check usage after enabling. Leave them off for development.
6. When ready, release the Railway server and Vercel project with the new lockfile. The existing schema initializer applies 017_admin.sql. Verify the migration files are bundled. Open https://admin.inflix.live in a separate browser profile. Sign in with inflixclub@gmail.com and a fresh code. The first successful login pins that Google account ID. Ordinary INFLIX login grants no admin access.
7. Check Health and open a test room with a signed-in account. Allow several minutes for sampling. Confirm the dashboard updates, sign out, and verify another Google account cannot enter. Test moderation only with disposable records. Suspension removes World profile and connection data. Restoration only restores permission.

## Interpretation

Online means a visible signed-in client checked in within three minutes. Dates use India time. New activity tracking has no historical backfill. Room counts and play minutes are estimates and short visits can be missed. Playback source is the latest observed category. The dashboard excludes room codes, playback URLs and private conversation history. Submitted report evidence may contain private content.

Notification counts reflect retained jobs and provider outcomes. Acceptance cannot prove a device displayed a push or an email reached an inbox. Next attempts cover queued work. Future reminders depend on eligibility when the scheduler runs.

Sessions expire after 15 idle minutes or eight hours total. The running metrics monitor prunes room and activity records after 31 days of inactivity and audit entries after 90 days. For emergency lockdown disable owner sign-in by removing the production admin secret and releasing that configuration, then revoke admin_sessions in the official database before re-enabling access.
