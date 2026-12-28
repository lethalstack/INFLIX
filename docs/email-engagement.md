# Optional INFLIX email

## Deploy with sending off

Deploy the API and frontend together. Leave ENGAGEMENT_ENABLED=false and do not start the worker. Include backend/src/database/migrations/012_engagement.sql in both server builds. The existing ensureAuthSchema runner applies it automatically on first database use. It creates three new tables without backfilling preferences. Keep the existing account mail configuration unchanged.

Check Settings → Email and World → My Profile → Email notifications with a signed-in test account. All five categories start off. Promotions record consent only. Essential emails remain independent. Preferences saved before worker startup can qualify for still-active events after opt-in.

## Enable later

1. Verify a sending subdomain such as updates.inflix.live in Resend. Publish the exact SPF TXT, return-path MX and DKIM records provided for the selected region. Preserve existing mail records. Review inherited DMARC policy first. If none exists, start with a monitoring TXT record at _dmarc.updates.inflix.live with value `v=DMARC1; p=none`. Verify alignment in received headers before enforcing a stricter policy. See [domain setup](https://resend.com/docs/dashboard/domains/introduction) and [DMARC](https://resend.com/docs/dashboard/domains/dmarc).
2. Use an isolated staging database and test inbox first. Configure a separate persistent Node worker using the same build and database as the app. Supply TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, RESEND_API_KEY, ENGAGEMENT_FROM (bare verified address), ENGAGEMENT_ORIGIN (public HTTPS frontend origin without trailing slash) and ENGAGEMENT_ENABLED=true. Never use VITE_ for secrets. Optional ENGAGEMENT_STATUS_KEY needs Resend email retrieval access for bounce and complaint checks. Without it monitor the provider dashboard manually. Review hosting and provider costs first.
3. Start one worker with `node backend/src/engagement/start.js`. Keep the existing web server command. Verify one opted-in post, link, unsubscribe and retry behavior before enabling production. Stop the worker to pause delivery. Keep the unsubscribe endpoint available. Redact unsubscribe URLs from logs.
4. The worker checks every 15 seconds, one send per cycle. One accepted optional email per rolling day per account. Friend posts and active-invitation roundups each have a seven-day limit. Room invites expire for email after one hour. No ordinary chat or online alerts. Five total attempts with 1, 4, 16 and 64 minute delays. Resend idempotency keys are stable per job. Jobs expire from history after 14 days. With the optional key, status sampling runs for up to 48 hours. It is not a guaranteed delivery receipt. Review email_suppressions before manually resolving any provider issue.
