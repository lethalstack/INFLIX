import { z } from 'zod/v3';

const video = z.string().regex(/^[\w-]{11}$/);
const input = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('search'), q: z.string().trim().min(1).max(100) }),
  z.object({ mode: z.literal('related'), id: video }),
  z.object({ mode: z.literal('channel'), id: video }),
  z.object({ mode: z.literal('comments'), id: video, order: z.enum(['time', 'relevance']) }),
  z.object({ mode: z.literal('replies'), parent: z.string().regex(/^[\w.-]{1,128}$/) }),
]);
const page = z.object({ page: z.string().max(512).optional() });
const cache = new Map();
class SearchLimit extends Error {}
let retrySearchAt = 0;
const unavailable = 'YouTube is unavailable right now. Try again later.';
async function api(method, params) {
  const query = new URLSearchParams(params);
  const key = method + '?' + query;
  const hit = cache.get(key);
  if (hit?.until > Date.now()) return hit.value;
  if (method === 'search' && Date.now() < retrySearchAt)
    throw new SearchLimit('YouTube search limit reached. You can still add a link in Queue.');
  const value = (async () => {
    let response, body;
    try {
      response = await fetch('https://www.googleapis.com/youtube/v3/' + key, {
        headers: { 'X-Goog-Api-Key': process.env.YOUTUBE_API_KEY },
        signal: AbortSignal.timeout(4500),
      });
      body = await response.json();
    } catch {
      throw new Error(unavailable);
    }
    if (!response.ok) {
      const reason = body.error?.errors?.[0]?.reason;
      if (reason === 'commentsDisabled') throw new Error('Comments are turned off for this video.');
      if (method === 'search' && /quotaExceeded|dailyLimitExceeded/i.test(reason)) {
        retrySearchAt = Date.now() + 60000;
        throw new SearchLimit('YouTube search limit reached. You can still add a link in Queue.');
      }
      if (/quota|limit/i.test(reason))
        throw new Error('YouTube’s request limit has been reached. Try again later.');
      throw new Error(unavailable);
    }
    return body;
  })();
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  cache.set(key, { value, until: Date.now() + (method === 'search' ? 3600000 : 300000) });
  try {
    return await value;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

export function discovery() {
  let reset = 0,
    count = 0;
  const recent = new Map();
  return async (data) => {
    if (!process.env.YOUTUBE_API_KEY)
      throw new Error('YouTube discovery isn’t set up yet. You can still add a link.');
    if (Date.now() > reset) {
      reset = Date.now() + 60000;
      count = 0;
    }
    const args = input.parse(data);
    const token = page.parse(data).page;
    // Reopening a feed or switching comment order should reuse the same page.
    const key = JSON.stringify([args, token]);
    const hit = recent.get(key);
    if (hit?.until > Date.now()) return hit.value;
    if (++count > 15) throw new Error('Take a moment before loading more videos or comments.');
    const value = loadPage(args, token);
    if (recent.size >= 24) recent.delete(recent.keys().next().value);
    recent.set(key, { value, until: Date.now() + 60000 });
    try {
      return await value;
    } catch (error) {
      recent.delete(key);
      throw error;
    }
  };
}

async function loadPage(args, token) {
  const paging = { maxResults: '15', ...(token ? { pageToken: token } : {}) };
  if (args.mode === 'comments' || args.mode === 'replies') {
    const result =
      args.mode === 'comments'
        ? await api('commentThreads', {
            part: 'snippet',
            textFormat: 'plainText',
            videoId: args.id,
            order: args.order,
            ...paging,
          })
        : await api('comments', {
            part: 'snippet',
            textFormat: 'plainText',
            parentId: args.parent,
            ...paging,
          });
    return {
      next: result.nextPageToken,
      items: result.items.map((row) => {
        const { id, snippet: s } = row.snippet.topLevelComment || row;
        return {
          id,
          author: s.authorDisplayName,
          avatar: s.authorProfileImageUrl,
          text: s.textDisplay,
          likes: s.likeCount,
          date: s.publishedAt,
          replies: row.snippet.totalReplyCount || 0,
        };
      }),
    };
  }
  let source;
  if (args.mode !== 'search') {
    source = (await api('videos', { part: 'snippet', id: args.id })).items[0]?.snippet;
    if (!source) throw new Error('This video is unavailable.');
  }
  // Channel uploads use the standard read quota, even when search is exhausted.
  let uploads =
    args.mode === 'channel' || (args.mode === 'related' && token?.startsWith('uploads:'));
  let ids, next;
  if (!uploads) {
    const q = source
      ? source.title.replace(/[|#]/g, ' ').trim().split(/\s+/).slice(0, 9).join(' ')
      : args.q.replace(/\s+/g, ' ').toLowerCase();
    try {
      const result = await api('search', {
        part: 'snippet',
        type: 'video',
        videoEmbeddable: 'true',
        videoSyndicated: 'true',
        q,
        ...paging,
      });
      ids = result.items.map((v) => v.id.videoId);
      next = result.nextPageToken;
    } catch (error) {
      if (!(error instanceof SearchLimit) || !source) throw error;
      uploads = true;
    }
  }
  if (uploads) {
    const channel = await api('channels', { part: 'contentDetails', id: source.channelId });
    const playlistId = channel.items[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) throw new Error('No uploads available for this channel.');
    const result = await api('playlistItems', {
      part: 'contentDetails',
      playlistId,
      maxResults: '15',
      ...(token?.startsWith('uploads:') ? { pageToken: token.slice(8) } : {}),
    });
    ids = result.items.map((v) => v.contentDetails.videoId);
    next = result.nextPageToken ? 'uploads:' + result.nextPageToken : undefined;
  }
  ids = ids.filter((id) => id && id !== args.id);
  const details = ids.length
    ? (
        await api('videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: ids.join(','),
        })
      ).items
    : [];
  return {
    next,
    items: details
      .filter((v) => v.status.embeddable)
      .map((v) => ({
        id: v.id,
        title: v.snippet.title,
        channel: v.snippet.channelTitle,
        duration: v.contentDetails.duration,
        views: v.statistics?.viewCount,
        live: v.snippet.liveBroadcastContent === 'live',
      })),
  };
}
