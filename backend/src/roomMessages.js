const greetings = [
  'rolled in. 🍿',
  'hit the scene.',
  'rode into town. 🤠',
  'pulled up.',
  'joined the crew. 🎬',
  'walked in like a boss.',
  'grabbed shotgun.',
  'made it past curfew. 🌙',
  'is in the house.',
  'took the front row. 🎟️',
];

const farewells = [
  'rode off. 🌙',
  'hit the road.',
  'left town. 🌵',
  'clocked out.',
  'took the back exit.',
  'called it a night. 💤',
  'slipped away.',
  'went off the grid.',
  'caught the last ride. 🚕',
  'cut to credits. 🎬',
];

// Persist each rotation with the room, independent of chat history trimming.
export function memberMessage(room, event, name) {
  const lines = event === 'join' ? greetings : farewells;
  const cursor = room.messageRotation ??= {};
  const index = cursor[event] ?? Math.floor(Math.random() * lines.length);
  cursor[event] = (index + 1) % lines.length;
  return name + ' ' + lines[index];
}
