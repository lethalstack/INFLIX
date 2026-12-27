# INFLIX notifications

## Enable background delivery

1. Generate a VAPID key pair once with `node_modules/.bin/web-push generate-vapid-keys` in a private terminal. Keep the private key in server secrets.
2. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (an HTTPS contact URL or a mailto address) on the World API and the persistent room server. Both services need the same keys, authentication settings and Turso database. Keep staging separate. Keep the keys stable across releases.
3. Deploy both services and the frontend over HTTPS. The existing schema initializer applies migrations 008 and 009. Keep a room server running to drain push jobs from the shared database. It checks every two seconds and also wakes on local events. Delivery time depends on the browser, push provider, OS settings and connectivity.
4. Distribute the updated Android app for the INFLIX alerts channel. Verify the production package and website association for Trusted Web Activity notification delegation. Standalone browser notifications use system sounds. Android users can change or mute the channel.
5. Open the updated app once per device. Enable notifications from the home bell or account menu. Existing grants register automatically. Guests can receive public invitations. Sign in for private Connections alerts.

## Verify with two test devices

- Use an isolated test environment. Publish one invitation. Only the other device should see the title. Editing the invitation must not trigger another broadcast.
- Background the second phone. Send one room message and one private message. Check the Android channel and tap each alert. With a room open, alerts route to Chat, Connections or Discovery. Without a room, enter one to access World.
- Leave World closed on the second phone. Send two private messages. Check both badges and the conversation count, then open that thread. Unrelated unread messages should remain counted.
- Mute notifications and repeat. Check that badges still update. Sign out and confirm that private alerts stop.
- Run `node --test tests/push.test.js tests/world.test.js` for offline routing and unread checks. No real push services are contacted by those tests.

The persistent worker checks every minute for open invitations with three hours or less remaining. Migration 009 records each reminder once across restarts. Delivery uses the current title and skips closed, expired or hidden posts and the signed-in author. Devices must have enabled notifications.
