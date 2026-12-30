export const invalidCode = 'Invalid code. Enter a six-character room code or a valid invite link.';
export const missingRoom = 'Room not found. Check the code or ask for a new invite. The room may have expired.';

export function roomCode(raw: string) {
  const value = raw.trim();
  const link = /^(?:https?:\/\/[^/]+)?\/room\/([A-Z2-9]{6})(?:[/?#].*)?$/i.exec(value);
  return (link?.[1] ?? value).toUpperCase();
}

export function requireRoomCode(raw: string) {
  const code = roomCode(raw);
  if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error(invalidCode);
  return code;
}

export function roomError(message: string) {
  return /room (?:could not be found|not found)/i.test(message) ? missingRoom : message;
}
