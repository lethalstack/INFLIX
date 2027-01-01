import { resolveRumble, rumbleVideoUrl } from './rumble.js';
import { z } from 'zod/v3';

const search = z.string().trim().min(1).max(100);
const input = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('dailymotion'), q: search, page: z.number().int().min(2).max(100).optional() }),
  z.object({ mode: z.literal('kick'), q: search.optional(), page: z.number().int().min(2).max(100).optional() }),
  z.object({ mode: z.literal('rumble'), q: z.string().trim().min(1).max(2048) }),
  z.object({
    mode: z.literal('vimeo'),
    q: search,
    page: z.number().int().min(2).max(1000).optional(),
  }),
  z.object({
    mode: z.literal('twitch'),
    q: search.optional(),
    page: z.string().max(512).optional(),
  }),
  z.object({
    mode: z.literal('vod'),
    channel: z.string().regex(/^\d{1,24}$/),
    page: z.string().max(512).optional(),
  }),
]);
const cooldown = new Map();
async function json(provider, url, options) {
  if (Date.now() < cooldown.get(provider))
    throw new Error(provider + ' is busy. Please try again later.');
  let response;
  try {
    response = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
    });
  } catch {
    throw new Error(provider + ' could not be reached.');
  }
  if (response.status === 429) {
    const reset = Number(response.headers.get('ratelimit-reset')) * 1000;
    cooldown.set(provider, reset > Date.now() ? reset : Date.now() + 60000);
    throw new Error(provider + ' rate limit reached. Try again later.');
  }
  if (response.status === 401 && provider === 'Twitch') tokenRequest = undefined;
  if (response.status === 401 || response.status === 403)
    throw new Error(provider + ' denied access. Check server credentials and permissions.');
  if (!response.ok) throw new Error(provider + ' could not load these results.');
  return response.json();
}
function image(value, domain) {
  if (!value) return '';
  const url = URL.parse(value);
  return url?.protocol === 'https:' && url.hostname.endsWith('.' + domain) ? url.href : '';
}
async function vimeo({ q, page = 1 }) {
  const token = process.env.VIMEO_ACCESS_TOKEN;
  if (!token) throw new Error('Vimeo search is not configured yet.');
  const params = new URLSearchParams({
    query: q,
    page: String(page),
    per_page: '15',
    filter: 'embeddable',
    filter_embeddable: 'true',
    fields:
      'uri,name,user.name,duration,pictures.sizes,privacy.embed,privacy.view,status,stats.plays',
  });
  const result = await json('Vimeo', 'https://api.vimeo.com/videos?' + params, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const items = result.data.flatMap((v) => {
    const id = /^\/videos\/(\d{6,})$/.exec(v.uri)?.[1];
    if (
      !id ||
      v.privacy?.embed !== 'public' ||
      v.privacy.view !== 'anybody' ||
      v.status !== 'available'
    )
      return [];
    const sizes = v.pictures?.sizes || [];
    return [
      {
        id,
        title: v.name,
        channel: v.user?.name || 'Vimeo',
        duration:
          'PT' +
          Math.floor(v.duration / 3600) +
          'H' +
          (Math.floor(v.duration / 60) % 60) +
          'M' +
          (v.duration % 60) +
          'S',
        views: v.stats?.plays,
        thumbnail: image((sizes.find((s) => s.width >= 200) || sizes.at(-1))?.link, 'vimeocdn.com'),
        url: 'https://vimeo.com/' + id,
      },
    ];
  });
  return { items, next: result.paging?.next && page < 1000 ? page + 1 : undefined };
}

let tokenRequest;
async function twitchToken(client_id, client_secret) {
  if (tokenRequest && (await tokenRequest).expires <= Date.now()) tokenRequest = undefined;
  if (!tokenRequest)
    tokenRequest = json('Twitch', 'https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id, client_secret, grant_type: 'client_credentials' }),
    })
      .then((t) => ({ value: t.access_token, expires: Date.now() + t.expires_in * 1000 - 60000 }))
      .catch((error) => {
        tokenRequest = undefined;
        throw error;
      });
  return (await tokenRequest).value;
}
async function twitch({ q, channel, page }) {
  const client = process.env.TWITCH_CLIENT_ID,
    secret = process.env.TWITCH_CLIENT_SECRET;
  if (!client || !secret) throw new Error('Twitch discovery is not configured yet.');
  const path = channel ? 'videos' : q ? 'search/channels' : 'streams';
  const params = new URLSearchParams({
    first: '15',
    ...(channel ? { user_id: channel } : q ? { query: q } : {}),
    ...(page ? { after: page } : {}),
  });
  const token = await twitchToken(client, secret);
  const result = await json('Twitch', 'https://api.twitch.tv/helix/' + path + '?' + params, {
    headers: { 'Client-Id': client, Authorization: 'Bearer ' + token },
  });
  const items = result.data.flatMap((v) => {
    const login = v.broadcaster_login || v.user_login;
    if (channel ? !/^\d+$/.test(v.id) || v.viewable !== 'public' : !/^\w+$/.test(login || ''))
      return [];
    const live = !channel && (!q || v.is_live);
    const name = v.display_name || v.user_name || login;
    return [
      {
        id: channel ? v.id : login,
        live,
        channel: name,
        title: channel || live ? v.title || name : name,
        channelId: channel ? undefined : q ? v.id : v.user_id,
        offline: !channel && !live,
        game: v.game_name,
        views: v.view_count ?? v.viewer_count,
        duration: channel ? 'PT' + v.duration.toUpperCase() : '',
        thumbnail: image(
          (v.thumbnail_url || '').replace(/%?\{width\}/g, '320').replace(/%?\{height\}/g, '180'),
          'jtvnw.net',
        ),
        url: 'https://www.twitch.tv/' + (channel ? 'videos/' + v.id : login),
      },
    ];
  });
  return { items, next: result.pagination?.cursor };
}

async function dailymotion({ q, page = 1 }) {
  const params = new URLSearchParams({
    fields: 'id,title,thumbnail_360_url,owner.screenname,duration,allow_embed',
    search: q, limit: '15', page: String(page),
  });
  const result = await json('Dailymotion', 'https://api.dailymotion.com/videos?' + params);
  const items = result.list.filter(v => v.allow_embed && /^[a-z0-9]+$/i.test(v.id)).map(v => ({
    id: v.id, title: v.title, channel: v['owner.screenname'], live: false,
    thumbnail: image(v.thumbnail_360_url, 'dmcdn.net'),
    duration: 'PT' + Math.floor(v.duration / 3600) + 'H' + Math.floor(v.duration / 60) % 60 + 'M' + v.duration % 60 + 'S', url: 'https://www.dailymotion.com/video/' + v.id,
  }));
  return { items, next: result.has_more && page < 100 ? page + 1 : undefined };
}

function validKickChannel(c) {
  return c && !c.is_banned && typeof c.slug === 'string' && /^[a-z0-9_-]{1,40}$/i.test(c.slug);
}

async function kick({ q, page = 1 }) {
  if (!q) {
    const params = new URLSearchParams({ sort: 'desc', limit: '20', page: String(page) });
    const result = await json('Kick', 'https://kick.com/stream/livestreams/en?' + params);
    const items = result.data.flatMap(stream => {
      const c = stream.channel;
      if (!stream.is_live || !validKickChannel(c)) return [];
      return [{
        id: c.slug, url: 'https://kick.com/' + c.slug, live: true, duration: '',
        title: stream.session_title || c.slug, channel: c.user?.username || c.slug,
        game: stream.categories?.[0]?.name, views: stream.viewer_count,
        thumbnail: image(stream.thumbnail?.src, 'kick.com'),
      }];
    });
    return { items, next: result.next_page_url && page < 100 ? page + 1 : undefined };
  }
  const term = q.replace(/^(?:https:\/\/(?:www\.)?kick\.com\/|@)/i, '').replace(/\/$/, '');
  const lookup = name => json('Kick', 'https://kick.com/api/search?' + new URLSearchParams({ searched_word: name }));
  let result = await lookup(term);
  // Kick treats spaces literally. Keep display-name results when available.
  const handle = term.replace(/\s+/g, '');
  if (!result.channels.length && handle && handle !== term) result = await lookup(handle);
  const items = result.channels.filter(validKickChannel).map(c => ({
    id: c.slug, title: c.user?.username || c.slug, channel: c.isLive ? 'Live on Kick' : 'Offline',
    live: !!c.isLive, url: 'https://kick.com/' + c.slug, duration: '',
  }));
  return { items: items.sort((a, b) => Number(b.live) - Number(a.live)) };
}

async function rumble({ q }) {
  const direct = q.match(/^https:\/\/(?:www\.)?rumble\.com\/embed\/(?:u[a-z0-9]+\.)?(v[a-z0-9]+)\/?(?:[?#].*)?$/i);
  if (direct || rumbleVideoUrl(q)) {
    const url = direct ? 'https://rumble.com/embed/' + direct[1] + '/' : await resolveRumble(q);
    const title = direct ? 'Rumble video' : new URL(q).pathname.replace(/^\/v\w+-?|\.html$/gi, '').replaceAll('-', ' ');
    return { items: [{ id: url, title: title || 'Rumble video', channel: 'Rumble', url, duration: '', live: false }] };
  }
  if (/^https?:/i.test(q)) throw new Error('Paste a public Rumble video or embed link.');
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (!key) throw new Error('Search on Rumble, then paste the video link here.');
  const params = new URLSearchParams({ q: 'site:rumble.com ' + q, count: '15' });
  const data = await json('Rumble search', 'https://api.search.brave.com/res/v1/videos/search?' + params,
    { headers: { 'X-Subscription-Token': key } });
  return { items: (data.results || []).flatMap(v => {
    const url = rumbleVideoUrl(v.url);
    return url ? [{ id: url, title: v.title, channel: v.video?.creator || 'Rumble',
      thumbnail: image(v.thumbnail?.src, 'brave.com'), url, duration: '', live: false }] : [];
  }) };
}

export function providerDiscovery() {
  let calls = [];
  return async (data) => {
    const args = input.parse(data);
    const now = Date.now();
    calls = calls.filter((t) => now - t < 60000);
    if (calls.length >= 24) throw new Error('Take a moment before searching again.');
    calls.push(now);
    if (args.mode === 'dailymotion') return dailymotion(args);
    if (args.mode === 'kick') return kick(args);
    if (args.mode === 'rumble') return rumble(args);
    return args.mode === 'vimeo' ? vimeo(args) : twitch(args);
  };
}

export const providerMedia = z.object({
  title: z.string().trim().min(1).max(100),
  url: z
    .string()
    .max(150)
    .regex(/^https:\/\/(vimeo\.com\/\d{6,}|www\.dailymotion\.com\/video\/[a-zA-Z0-9]+|kick\.com\/[a-zA-Z0-9_-]{1,40}|rumble\.com\/embed\/(?:u[a-z0-9]+\.)?v[a-z0-9]+\/|www\.twitch\.tv\/(videos\/\d+|\w+))$/),
});
