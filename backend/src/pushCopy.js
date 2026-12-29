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
  ['%s 🔥 - You in?', 'Someone picked %s. Good taste, right? 😎'],
  ['👀 %s - Anyone in?', 'Up for %s? Go see who’s watching 🍿'],
  ['%s 🎬 Movie time?', 'Fancy watching %s? 🤙 Find some company.'],
  ['%s - Save me a seat? 🍿', 'Someone’s up for %s. Wanna meet them? 👋'],
  ['🎟️ %s - Interested?', 'Found a watch pick: %s. Curious? 👀'],
  ['%s 👀 Thoughts?', 'What do you think of %s? Go say hey ✌️'],
  ['%s - Why not? 😏', 'Someone wants to watch %s. Could be fun ✨'],
  ['🍿 %s - Count me in?', 'Good company makes %s even better 🤝'],
  ['%s - Feeling it? ⚡', 'Here’s a watch pick 👀 %s. Check it out.'],
  ['🎬 %s - First pick?', 'First watch or rewatch? %s sounds like a plan 🤙'],
  ['%s 🤙 Wanna watch?', 'Someone’s interested in %s. Break the ice 😎'],
  ['%s - What’s the vibe? ✨', 'Could %s be your next watch? 🍿'],
  ['👀 %s caught your eye?', 'Someone posted %s. See who’s behind it 🎬'],
  ['%s - Movie buddy? 🫶', 'Find someone to enjoy %s with 🤝'],
  ['%s 🍿 Good pick?', 'So... %s? 👀 See who’s interested.'],
  ['🔥 %s - Let’s watch?', 'How about %s? Find your watch buddy 🎟️'],
  ['%s - Curious? 👀', 'Someone picked %s. Go check the vibe ✨'],
  ['%s 😎 - Your kind?', 'Is %s your kind of watch? Say hey 👋'],
  ['🎥 %s - Give it a go?', 'Something to watch, someone to meet: %s 🤙'],
  ['%s - Sounds good? 🎬', 'Thinking about %s? You’re not alone 👀'],
  ['%s ✌️ Up for it?', 'A fellow viewer picked %s. Go meet them 🫶'],
  ['🍿 %s - Next watch?', 'Still deciding what to watch? Try %s 😏'],
  ['%s - Worth a look? 👀', 'Someone’s got %s on their watchlist. Check in 🎬'],
  ['%s ⚡ - Feeling curious?', 'Less scrolling, more watching. How about %s? 🍿'],
  ['%s - Find your crew 🤝', 'Someone’s up for %s. Start with a hello 👋'],
  ['😏 %s - Tempted?', 'Your next watch could be %s. Go explore ✨'],
  ['%s 🎟️ Anyone watching?', 'See who’s interested in %s. Make a connection 🤙'],
  ['%s - A little cinema? 🎬', 'How about %s and some good company? 🫶'],
  ['%s 👀 - The next pick?', 'Someone chose %s. Wanna know who? 😎'],
  ['%s - Let’s hang out 🍿', 'Find someone who wants to watch %s. Say hey ✌️'],
];

export function movieCopy(title, preferred, device) {
  const tonight =
    typeof preferred === 'string' &&
    /^tonight[.!?]?$/i.test(preferred.trim());

  const [headline, body] = choose(
    'post:' + device,
    movies,
    ['%s 🍿 - You in?', 'Up for %s? Say hey 👋'],
  );

  const line = body.replace(
    '%s',
    tonight ? '“%s” tonight' : '“%s”',
  );

  return {
    title: insert(headline, title, 'Movie', 28, 30),
    body: insert(line, title, 'a movie', 32, 65),
  };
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
  // Morning
  [
    ['%s is online ☕', 'A little catch-up sounds good, right? 😎'],
    ['☀️ %s just popped in', 'Start with a hey 👋 See where it goes.'],
    ['%s is here ✨', 'Got something funny to share? 😂'],
    ['%s 👀 Just came online', 'Well, hello there. Go say hey 🤙'],
    ['%s is online 🚀', 'A little company never hurts 🫶'],
    ['Hey, %s is here 👋', 'Found a good clip? You know who to send it to 😏'],
    ['%s just showed up 😎', 'Good vibes incoming ✨ Say hello.'],
    ['%s is around 🤙', 'Coffee ☕ and a quick catch-up?'],
    ['⚡ %s is online', 'Got a minute? Make it a fun one 😂'],
    ['%s is here 🫶', 'Sometimes a simple hey is all it takes ✌️'],
  ],

  // Afternoon
  [
    ['%s is online 🚀', 'Looks like things just got interesting 👀'],
    ['%s just dropped in ⚡', 'Take a little break. Send something funny 😂'],
    ['👀 %s is around', 'Got a random video? 🎬 Share the chaos.'],
    ['%s is online 😎', 'Less scrolling, more hanging out 🤙'],
    ['%s is here 🔥', 'So... 👀 what’s the move?'],
    ['%s just popped in ✌️', 'A quick hello could turn into a watch party 🍿'],
    ['Yo, %s is online 🤙', 'Bored? 😏 You’ve got company.'],
    ['%s is around 🎬', 'Found something worth watching? Share it 🍿'],
    ['%s is online 😂', 'Send a clip. See who laughs first 👀'],
    ['✨ %s just showed up', 'A little catch-up wouldn’t hurt 🫶'],
  ],

  // Evening
  [
    ['%s is online 😈', 'So... 🍿 what’s the move?'],
    ['%s just showed up 🔥', 'One movie, good company. Sounds nice, huh? 😎'],
    ['👀 %s is here', 'Got something on your watchlist? 🎬'],
    ['%s is online 🍿', 'Movie, clips or just a chat? Your call 🤙'],
    ['%s is around 🚀', 'Well, well, well... 👀 Go say hey.'],
    ['⚡ %s just dropped in', 'Something worth watching? Share the pick 🎟️'],
    ['%s is online 😏', 'Who gets to pick the movie? 😂'],
    ['%s is here 🎬', 'Good cinema. Good company. That’s the vibe ✨'],
    ['%s just popped in 🤙', 'Forget the endless scrolling 👀 Go hang out.'],
    ['%s is online 🫶', 'Catch up, laugh a little, see where it goes ✌️'],
  ],

  // Late night
  [
    ['%s is online 🌙', 'A little conversation hits different ✨'],
    ['%s is around 👀', 'One more video? Famous last words 😂'],
    ['🦉 %s just popped in', 'Got something interesting to share? 🎬'],
    ['%s is here 😈', 'So... what are we watching? 🍿'],
    ['%s is online 🌌', 'Random conversations are sometimes the best 🤙'],
    ['%s just showed up 😎', 'A movie or a little chaos? 👀 Your call.'],
    ['%s is around ✨', 'One good clip can turn into ten 😂'],
    ['👀 %s is online', 'Got a minute? Go start a conversation 🫶'],
    ['%s is here 🍿', 'Something cinematic sounds pretty good 🎬'],
    ['%s just dropped in 🤭', 'Share that ridiculously funny video 😂'],
  ],

  // Returning friend
  [
    ['%s is back! 🚀', 'Well, well, well... 👀 Time to catch up.'],
    ['👀 %s is back online', 'A familiar face! Go say hey 👋'],
    ['%s is back 😎', 'The catch-up episode starts here 🎬'],
    ['%s just came back 🔥', 'Got something good to share? 🍿'],
    ['%s is back! 🫶', 'A little reunion sounds nice, right? 🤝'],
    ['⚡ %s is back', 'Time for a hello and maybe a movie? 🎟️'],
    ['%s is back online 🤙', 'Pick up the conversation. See where it goes ✨'],
    ['%s is back 🎉', 'Got a funny clip saved? Now’s your chance 😂'],
    ['%s is back 👀', 'So... what did you miss? Go catch up ✌️'],
    ['%s just returned ✨', 'Good to see a familiar face again 🫶'],
  ],
];

export function onlineCopy(name, variant, device) {
  const pairs = Number.isInteger(variant)
    ? (online[variant] ?? online[1])
    : online[1];

  const key = 'online:' + device;

  const pair = choose(
    key,
    pairs,
    ['%s is online 👋', 'Go say hey. See where it goes 🤙'],
  );

  return pair.map((line, i) =>
    insert(line, name, 'A friend', 28, i === 0 ? 30 : 65),
  );
}