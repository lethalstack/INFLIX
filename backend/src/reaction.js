import { randomUUID } from 'node:crypto';
import { z } from 'zod/v3';
import emojis from '../../shared/reactions.json' with { type: 'json' };

// Some keyboards omit the emoji presentation selector, especially on hearts.
const key = (emoji) => emoji.replaceAll('\uFE0F', '');
const supported = new Map(emojis.map((emoji) => [key(emoji), emoji]));
const selection = z.string().max(8).transform((value) => supported.get(key(value))).pipe(z.enum(emojis));

export function roomReaction(data, personId, name) {
  return { id: randomUUID(), personId, name, emoji: selection.parse(data?.emoji) };
}

import messageEmojis from '../../shared/messageReactions.json' with { type: 'json' };

export function reactToMessage(room, personId, data) {
  const { code, id, emoji } = z.object({
    code: z.literal(room.code), id: z.string().uuid(), emoji: z.enum(messageEmojis).nullable(),
  }).parse(data);
  const message = room.messages.find(m => m.id === id && !m.system);
  if (!message) throw new Error('This message is no longer available.');
  const reactions = message.reactions ??= {};
  if (emoji === null) delete reactions[personId];
  else reactions[personId] = emoji;
  return { code, id, reactions };
}
