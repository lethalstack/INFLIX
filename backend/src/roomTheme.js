import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import themes from '../../shared/themes.json' with { type: 'json' };

const presets = new Set(['default', ...Object.values(themes).flatMap(Object.keys)]);

export async function prepareTheme(input) {
  if (presets.has(input?.name)) return { name: input.name };
  // Accept only the bounded JPEG produced by the picker. Strip metadata and
  // re-encode before sending anything to another participant.
  const image = input?.image;
  if (
    input?.name === 'custom' &&
    typeof image === 'string' &&
    image.length <= 90000 &&
    /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(image)
  ) {
    try {
      const source = sharp(Buffer.from(image.split(',')[1], 'base64'), {
        limitInputPixels: 2560000,
      });
      if ((await source.metadata()).format === 'jpeg') {
        const bytes = await source.webp({ quality: 80 }).toBuffer();
        if (bytes.length <= 120000)
          return {
            name: 'custom',
            version: randomUUID(),
            image: 'data:image/webp;base64,' + bytes.toString('base64'),
          };
      }
    } catch {
      /* Reject corrupt uploads. */
    }
  }
  throw new Error('Choose a valid room background.');
}

export function themeInfo(room) {
  const theme = room.theme;
  if (!theme || theme.owner !== room.hostId) return undefined;
  return { name: theme.name, version: theme.version, owner: theme.owner };
}

export function themeImage(room, version) {
  if (!version || themeInfo(room)?.version !== version) throw new Error('The background changed.');
  return { image: room.theme.image };
}
