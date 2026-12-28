// Only keep template choices in memory. Each worker forgets inactive devices
// as the cache fills, so no notification history needs to be persisted.
const recent = new Map();
export function choose(key, pairs, fallback) {
  if (!pairs.length) return fallback;
  const last = recent.get(key);
  const choices = pairs.length === 1 ? pairs : pairs.filter((pair) => pair !== last);
  const pair = choices[Math.floor(Math.random() * choices.length)] ?? pairs[0];
  recent.delete(key);
  recent.set(key, pair);
  if (recent.size > 10000) recent.delete(recent.keys().next().value);
  return pair;
}

const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function label(value, fallback, limit) {
  const text =
    (typeof value === 'string' ? value : '')
      .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .trim() || fallback;
  const chars = Array.from(segments.segment(text), (part) => part.segment);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : text;
}

// Reserve space for the surrounding sentence before shortening the name or title.
function insert(line, value, fallback, maxLabel, budget) {
  const space = budget - Array.from(line.replace('%s', '')).length;
  return line.replace('%s', () => label(value, fallback, Math.min(maxLabel, space)));
}

const movies = [
  ['🍿 Save you a seat?', 'Up for %s? There’s room for one more.'],
  ['👀 Curious about the pick?', 'See who picked %s in INFLIX World.'],
  ['🎬 Watch buddy wanted', 'Team up for %s. You bring the snacks.'],
  ['✨ A little screen time?', 'How about %s? Say hi in World.'],
  ['🎟️ Open invitation', 'Join a fellow fan for %s.'],
  ['🔥 Tempted to join?', 'Catch %s with someone new.'],
  ['🛋️ Room on the couch', 'Anyone up for %s? Check the post.'],
  ['🎥 Worth a second look?', 'First watch or rewatch? Try %s.'],
  ['🗳️ What’s your vote?', 'Up for %s? Let them know.'],
  ['💬 Break the ice', 'Chat about %s. See where it goes.'],
];

export function movieCopy(title, preferred, device) {
  const tonight = typeof preferred === 'string' && /^tonight[.!?]?$/i.test(preferred.trim());
  const [headline, body] = choose('post:' + device, movies, ['🍿 New watch invite', 'Up for %s?']);
  const line = body.replace('%s', tonight ? '“%s” tonight' : '“%s”');
  return { title: headline, body: insert(line, title, 'a movie', 32, 65) };
}

// Use the same local clock as INFLIX account emails. Push subscriptions
// contain no recipient time zone. Keep the existing numeric job variant.
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  hourCycle: 'h23',
});
export function onlineVariant(now, seen) {
  // Invalid event times use the neutral daytime pool, never a false return.
  if (!Number.isFinite(now) || now <= 0 || now > 8.64e15) return 1;
  const hour = Number(clock.format(now));
  const away = Number.isFinite(seen) && seen > 0 && now - seen >= 86400000;
  const period = away ? 4 : hour < 5 || hour >= 22 ? 3 : hour < 12 ? 0 : hour < 17 ? 1 : 2;
  return period;
}

const online = [
  [
    ['☀️ %s is online!', 'Start the day with a hello.'],
    ['☕ Coffee and a catch-up?', '%s just popped in. Say good morning!'],
    ['🌤️ %s just popped in!', 'Send that clip you saved last night.'],
    ['🥐 Breakfast crew?', '%s is here. Bring a friend and a clip.'],
    ['👋 Yo, %s is online!', 'What made you laugh this morning? Share it.'],
  ],
  [
    ['✨ %s just popped in!', 'Got a spare minute? Catch up over a clip.'],
    ['💬 Taking a break?', '%s is online. Send a quick hello.'],
    ['🎥 Boredom called. We declined.', '%s is here. Pick a random video together.'],
    ['🔗 Got a link saved?', '%s is online. Invite a third and hit play.'],
    ['👀 Look who’s around', '%s is here. Make plans for later?'],
  ],
  [
    ['🌆 %s is online!', 'How was their day? A quick hello goes far.'],
    ['🍿 Got plans tonight?', '%s is here. Next episode with the crew?'],
    ['🔥 %s is here!', 'Send your funniest clip. Let them try to top it.'],
    ['🎬 Who gets the first pick?', '%s is online. Swap YouTube favorites.'],
    ['🟢 %s just showed up!', 'One link, a few friends, and you’ve got plans.'],
  ],
  [
    ['🌙 %s is around!', 'Late-night conversations hit different.'],
    ['🦉 Another night owl', '%s is online. Still up for a chat?'],
    ['✨ One more video?', '%s just popped in. Share a random find.'],
    ['🌌 %s is up too!', 'Invite another night owl and see what’s trending.'],
    ['🤭 Midnight giggles?', '%s is here. You know which clip to send.'],
  ],
  [
    ['👀 Look who’s back!', '%s just returned to INFLIX.'],
    ['🎉 %s is back!', 'Got a funny link saved for them?'],
    ['💬 Time for a catch-up', '%s is back. Start with a simple hey.'],
    ['🙌 The reunion episode', '%s is back online. Get the gang together!'],
    ['🍿 A familiar face', '%s is back. Pick up where you left off.'],
  ],
];

export function onlineCopy(name, variant, device) {
  const pairs = Number.isInteger(variant) ? (online[variant] ?? online[1]) : online[1];
  const key = 'online:' + device;
  const pair = choose(key, pairs, ['👋 A friend is online', '%s is here. Say hello!']);
  return pair.map((line, i) => insert(line, name, 'A friend', 28, i === 0 ? 30 : 65));
}
