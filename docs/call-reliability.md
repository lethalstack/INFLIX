# INFLIX call checks

## Local regression suite

Run from the repository root with dependencies and Playwright Chromium installed.

```sh
npm run build
node --test tests/rooms.test.js tests/redisRooms.test.js tests/call-ice.test.js
npx playwright test --config playwright.calls.config.ts
INFLIX_SOAK_SECONDS=1800 npx playwright test --config playwright.calls.config.ts -g "four simultaneous"
```

Run the browser commands one at a time. They start an isolated server on loopback port 3495 using the Redis room implementation, delayed mock Redis commands and WebSocket-only signaling at `/api/socket`. Its socket-drop endpoint is for local testing only. The empty ICE response exercises the STUN fallback. The browser uses synthetic microphones and cameras. The endurance test checks all twelve receiving directions for increasing audio packet counts and decoded video frames every 15 seconds. It fails on peer restarts or recreations. It cannot establish that every frame played, that the speaker produced audible sound or that two carriers can connect.

## Physical devices

Use a private test room with consenting participants on the same build. Use headphones to prevent echo. Check a laptop, Android Chrome and iPhone Safari where available. Include two different mobile networks, a distant participant and Wi-Fi. Record device/browser versions, network types and elapsed times without names or room codes.

1. Start with two microphones. Have each participant read a different number and confirm the other person heard it. Repeat with camera first. Check mute, unmute and camera off/on on each device.
2. Add two more participants one at a time. Confirm each of the six pairs works in both directions. Repeat in a new room with simultaneous activation.
3. Switch one device from Wi-Fi to mobile data, background and restore a phone, then refresh one tab and explicitly rejoin its call. Check that other pairs stay connected. Check microphone and camera access indicators after leaving.
4. Run for 30 minutes. Look for audio interruptions, frozen video and excessive battery or thermal load. Measure initial connection and recovery separately. The goals are 1–3 seconds and 3–10 seconds respectively when a viable route exists.

## Reading a failure

In the browser console while in the room run `await window.inflixCallStats()`. Compare two snapshots several seconds apart on each affected device. The function reads local state only. Do not share raw browser WebRTC dumps, room URLs, SDP, ICE addresses or credentials.

- `active` is intent. `registered` means the room server acknowledged participation. Rising `statusErrors` or `ackErrors` points to registration or signaling trouble. A successful acknowledgment does not prove receipt by another browser.
- Each peer entry describes one pair from this browser. Check `signaling`, `negotiationMs`, `ice`, `connection`, `lastError`, `lastFailure` and `exhausted`. Stable signaling and failed ICE suggest a network traversal problem. Missing answers alone cannot prove that TURN is needed.
- `localType` and `remoteType` show selected candidate types if available. `rtt` is in seconds. Inbound bytes, packets, decoded frames and cumulative packet loss come from the browser. First media times are sampled from peer creation and may include silence or black placeholder tracks. A value of -1 means not observed.
- Increasing counters with a blocked or paused audio element suggest a playback problem. Tap the page and check speaker routing, the call speaker button, device volume and remote microphone state. Muted video elements are intentional because audio plays separately.
- When a pair becomes unavailable, try switching networks or leaving and rejoining the call. A brief signaling outage need not interrupt healthy media.

## Adding TURN later

The browser calls the relative URL `/api/ice`. With a Vercel-hosted frontend, check the Vercel function first, even when Socket.IO goes to Railway. On each server actually serving ICE requests set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_API_TOKEN` as server secrets. Never put them in client variables. Alternatively the server accepts `ICE_SERVERS_JSON` as an array of RTCIceServer entries. Use short-lived credentials where possible.

After applying the server configuration, use fresh browser sessions and verify that the endpoint returns TURN URLs without revealing the provider token. Do not publish the endpoint response. Confirm a selected candidate type of `relay` and increasing media counters on a network where direct connectivity fails. Direct routes can still be preferred. A configuration test with fake credentials is not a relay test.
