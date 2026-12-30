# Optional INFLIX email

## Deploy with sending off

Deploy the API and frontend together. Leave ENGAGEMENT_ENABLED=false and do not start the worker. Include backend/src/database/migrations/012_engagement.sql in both server builds. The existing ensureAuthSchema runner applies it automatically on first database use. It creates three new tables without backfilling preferences. Keep the existing account mail configuration unchanged.

Check Settings → Notifications → Email notifications. First verification enables posts, invites, friends and weekly summaries. Existing account preferences stay unchanged. Promotions require separate consent. Essential emails remain independent. Preferences saved before worker startup can qualify for still-active events after opt-in.

## Enable on Railway

1. Verify a sending subdomain such as updates.inflix.live in Resend. Publish the exact SPF TXT, return-path MX and DKIM records provided for the selected region. Preserve existing mail records. Review inherited DMARC policy first. If none exists, start with a monitoring TXT record at _dmarc.updates.inflix.live with value `v=DMARC1; p=none`. Verify alignment in received headers before enforcing a stricter policy. See [domain setup](https://resend.com/docs/dashboard/domains/introduction) and [DMARC](https://resend.com/docs/dashboard/domains/dmarc).
2. Use an isolated staging database and test inbox first. Configure the existing Railway production service running npm run start:production. Use the same database as the app. For inflix.live the existing sender is notifications@inflix.live and the origin is https://www.inflix.live. Supply TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, RESEND_API_KEY, ENGAGEMENT_FROM (bare verified address), ENGAGEMENT_ORIGIN (public HTTPS frontend origin without trailing slash) and ENGAGEMENT_ENABLED=true. Never use VITE_ for secrets. Optional ENGAGEMENT_STATUS_KEY needs Resend email retrieval access for bounce and complaint checks. Without it monitor the provider dashboard manually. Review hosting and provider costs first.
3. Redeploy the existing production backend. Look for [INFLIX] Engagement worker started. Do not start a second worker. Set ENGAGEMENT_ENABLED=false and restart to disable it. Verify one opted-in post, link, unsubscribe and retry behavior before enabling production. Stop the worker to pause delivery. Keep the unsubscribe endpoint available. Redact unsubscribe URLs from logs.
4. The worker checks every 15 seconds, one send per cycle. One accepted optional email per rolling day per account. Friend posts and online transitions share a seven-day limit under Friends. Active-invitation roundups have their own seven-day limit. Room invites expire for email after one hour. Online emails require a visible connected friend who returned within 90 seconds and a recipient without a recent World heartbeat. Ordinary chats stay private. Five total attempts with 1, 4, 16 and 64 minute delays. Resend idempotency keys are stable per job. Jobs expire from history after 14 days. With the optional key, status sampling runs for up to 48 hours. It is not a guaranteed delivery receipt. Review email_suppressions before manually resolving any provider issue.

## Reminder and moderation limits

A scheduled hangout reminder can also reach a digest subscriber within 15 minutes of scheduling, after a week of subscription. It shares the weekly summary budget and yields to invitations and posts. Online and post push alerts each allow three events per device per rolling hour. Retries reuse the same slot.

In Admin → Reports, review a World post, select Email author, replace the rule placeholder and confirm. The admin API uses RESEND_API_KEY and RESEND_FROM_EMAIL independently of the engagement scheduler. Only the verified post owner is eligible. The warning reservation limits attempts to one per post and one per account per 24 hours. Check Resend for unconfirmed outcomes. Report resolution, post closure and suspension remain separate actions.
