import {prohibited} from '../safety.js';
const cache = new Map();
const kinds = { movie: 'Movie', tvMovie: 'Movie', tvSeries: 'Series', tvMiniSeries: 'Series' };
export function validPoster(url) {
  return (
    typeof url === 'string' &&
    /^https:\/\/m\.media-amazon\.com\/images\/M\/[\w@.-]{5,300}\.jpg$/.test(url)
  );
}
export async function lookupPosters(title, request = fetch) {
  if (typeof title !== 'string' || prohibited(title) || title.length > 100 || /@|https?:|\d{8}/i.test(title)) return [];
  const key = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_|_$/g, '');
  if (!key) return [];
  const hit = cache.get(key);
  if (hit?.until > Date.now()) return hit.items;
  const path = encodeURIComponent(key);
  const res = await request(
    'https://v3.sg.media-imdb.com/suggestion/' + encodeURIComponent([...key][0]) + '/' + path + '.json',
    { signal: AbortSignal.timeout(4500) },
  );
  if (!res.ok) throw Error('Catalogue unavailable');
  const { d } = await res.json();
  const items = (d || [])
    .filter(
      (item) =>
        Object.hasOwn(kinds, item.qid) && validPoster(item.i?.imageUrl) && typeof item.l === 'string',
    )
    .map((item) => ({
      title: item.l,
      year: item.y,
      type: kinds[item.qid],
      poster: item.i.imageUrl.replace(/_V1_\.jpg$/, '_V1_UX300_.jpg'),
    }))
    .slice(0, 6);
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  cache.set(key, { items, until: Date.now() + 3600000 });
  return items;
}

export function validVideoCover(value) {
  if (typeof value !== 'string' || value.length > 1024) return false;
  return /^https:\/\/i\.ytimg\.com\/vi\/[a-zA-Z0-9_-]{11}\/mqdefault\.jpg$/.test(value) ||
    /^https:\/\/(?:[a-z0-9-]+\.)*dmcdn\.net\/[^\s\\]+$/i.test(value);
}
