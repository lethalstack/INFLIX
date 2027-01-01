// Videos on Vimeo, Facebook, and Twitch play in those sites' own embedded players, driven by the
// same sync logic as <video> and YouTube. (Sites whose players can't be controlled from outside,
// such as X and Instagram, can't be kept in sync, so they aren't offered.)
import { YT_STATE, type YouTubeEngine } from './youtube';

export type Embed = {
  site: 'vimeo' | 'facebook' | 'twitch' | 'dailymotion' | 'rumble' | 'kick';
  url: string;
};

export type SyncedEmbed = {
  site: 'vimeo' | 'facebook' | 'twitch' | 'dailymotion';
  url: string;
};

export function isSyncedEmbed(embed: Embed): embed is SyncedEmbed {
  return embed.site === 'vimeo' || embed.site === 'facebook' || embed.site === 'twitch' || embed.site === 'dailymotion';
}


type Status = 'idle' | 'playing' | 'buffering' | 'paused' | 'ended';
// What each site's player has to do; the rest is the same for all of them.
type Site = {
  play(): unknown;
  pause(): void;
  seek(seconds: number): void;
  time(): number;
  duration(): number;
  setRate?(rate: number): void;
  setVolume(volume: number, muted: boolean): void;
  destroy(): void;
};
type Setup = (
  mount: HTMLElement,
  url: URL,
  emit: (status: Status, nativeToggle?: boolean) => void,
  fail: (message: string) => void,
  blocked: () => void,
) => Promise<Site>;

export function embedFor(link: string): Embed | null {
  let url: URL;

  try {
    url = new URL(link);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www|m|web|player)\./, '');

  if (url.protocol === 'https:' && !url.username && !url.password && !url.port && host === 'kick.com') {
    const channel = url.pathname.match(/^\/([a-z0-9_-]{1,40})\/?$/i)?.[1];
    if (channel) return { site: 'kick', url: 'https://player.kick.com/' + channel };
  }

  // Rumble official iframe links.
  if (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    host === 'rumble.com'
  ) {
    const id = url.pathname.match(/^\/embed\/(?:u[a-z0-9]+\.)?(v[a-z0-9]+)\/?$/i)?.[1];

    if (id) {
      return {
        site: 'rumble',
        url: `https://rumble.com/embed/${id}/`,
      };
    }
  }

  // Dailymotion public video links.
  if (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port
  ) {
    const dmHost = url.hostname.toLowerCase();
    let id: string | undefined;

    if (['dailymotion.com', 'www.dailymotion.com', 'm.dailymotion.com'].includes(dmHost)) {
      id = url.pathname.match(
        /^\/(?:embed\/)?video\/([a-z0-9]+)(?:_[^/]*)?\/?$/i
      )?.[1];
    } else if (dmHost === 'dai.ly') {
      id = url.pathname.match(/^\/([a-z0-9]+)\/?$/i)?.[1];
    }

    if (id) {
      return {
        site: 'dailymotion',
        url: `https://geo.dailymotion.com/player/x8lr5.html?video=${id}`,
      };
    }
  }



  // Build dedicated player URLs using only the video ID from the pasted link.



  if (host === 'vimeo.com' && /^\/\d{6,}/.test(url.pathname))
    return { site: 'vimeo', url: link };

  if (host === 'fb.watch' && url.pathname.length > 1)
    return { site: 'facebook', url: link };

  if (
    host === 'facebook.com' &&
    /^\/(videos?|watch|reel|share\/[vr])\b/.test(url.pathname)
  ) {
    return { site: 'facebook', url: link };
  }

  if (host === 'twitch.tv' && /^\/(videos\/\d+|\w+)\/?$/.test(url.pathname))
    return { site: 'twitch', url: link };

  return null;
}

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string) {
  let loading = scripts.get(src);
  if (!loading) {
    loading = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scripts.delete(src);
        script.remove();
        reject(new Error('The player could not load.'));
      };
      document.head.append(script);
    });
    scripts.set(src, loading);
  }
  return loading;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const dailymotion: Setup = async (mount, url, emit, fail) => {
  await loadScript('https://geo.dailymotion.com/libs/player/x8lr5.js');
  if (!mount.isConnected) throw new DOMException('Player removed', 'AbortError');
  const sdk = (window as any).dailymotion;
  // The SDK replaces its target. Keep the room's mount intact for teardown.
  const target = document.createElement('div');
  target.id = 'dm-' + crypto.randomUUID();
  mount.append(target);
  const player = await sdk.createPlayer(target.id, {
    video: url.searchParams.get('video'),
    params: { autostart: 'off' },
  });
  let position = 0, duration = NaN, ended = false;
  const track = (state: { videoTime: number; videoDuration: number }) => {
    if (Number.isFinite(state.videoTime)) position = state.videoTime;
    if (state.videoDuration > 0) duration = state.videoDuration;
  };
  const events = sdk.events;
  player.on(events.VIDEO_TIMECHANGE, track);
  player.on(events.VIDEO_PLAYING, (state: Parameters<typeof track>[0]) => {
    ended = false;
    track(state);
    emit('playing');
  });
  player.on(events.VIDEO_BUFFERING, () => { if (!ended) emit('buffering'); });
  player.on(events.VIDEO_PAUSE, () => { if (!ended) emit('paused'); });
  player.on(events.VIDEO_END, () => { ended = true; emit('ended'); });
  player.on(events.PLAYER_ERROR, () => fail('Dailymotion could not play this video.'));
  track(await player.getState());
  return {
    play: () => player.play(),
    pause: () => void Promise.resolve(player.pause()).catch(() => {}),
    seek(seconds) {
      position = seconds;
      void Promise.resolve(player.seek(seconds)).catch(() => {});
    },
    time: () => position,
    duration: () => duration,
    setVolume(volume, muted) {
      void Promise.resolve(player.setVolume(volume)).catch(() => {});
      void Promise.resolve(player.setMute(muted)).catch(() => {});
    },
    destroy: () => void Promise.resolve(player.destroy()).catch(() => {}),
  };
};

const vimeo: Setup = async (mount, url, emit, fail) => {
  await loadScript('https://player.vimeo.com/api/player.js');
  const player = new (window as any).Vimeo.Player(mount, {
    url: url.href,
    // Let Vimeo paint opaque black bars when the room is taller than the video.
    transparent: false,
    controls: false,
    playsinline: true,
    autopause: false,
    dnt: true,
  });
  // Vimeo only answers questions asynchronously, so the position is kept from its updates.
  let position = 0,
    at = Date.now(),
    duration = NaN,
    rate = 1,
    playing = false;
  const mark = (seconds: number) => {
    position = seconds;
    at = Date.now();
  };
  const time = () => (playing ? position + ((Date.now() - at) / 1000) * rate : position);
  const stopped = (status: Status) => {
    mark(time());
    playing = false;
    emit(status);
  };
  player.on('timeupdate', (data: { seconds: number; duration: number }) => {
    mark(data.seconds);
    duration = data.duration;
  });
  player.on('playing', () => {
    mark(position);
    playing = true;
    emit('playing');
  });
  player.on('bufferstart', () => stopped('buffering'));
  player.on('bufferend', async () => {
    if (!(await player.getPaused())) {
      mark(position);
      playing = true;
      emit('playing');
    }
  });
  player.on('pause', () => stopped('paused'));
  player.on('ended', () => stopped('ended'));
  player.on('error', (error: { name?: string }) => {
    if (error.name === 'PrivacyError' || error.name === 'NotFoundError')
      fail('This Vimeo video is private, removed, or can’t play on other websites.');
  });
  // A Vimeo connection denial can leave the iframe without an SDK handshake.
  let deadline: number | undefined;
  try {
    duration = await Promise.race([
      player.ready().then(() => player.getDuration()),
      new Promise<never>((_, reject) => {
        deadline = window.setTimeout(() => reject(new Error(
          'Vimeo didn’t load. Check your connection or try another video.',
        )), 20000);
      }),
    ]);
  } catch (error) {
    void player.destroy().catch(() => {});
    throw error;
  } finally {
    window.clearTimeout(deadline);
  }
  return {
    play: () => player.play(),
    pause: () => void player.pause().catch(() => {}),
    seek(seconds) {
      mark(seconds);
      player.setCurrentTime(seconds).catch(() => {});
    },
    time,
    duration: () => duration,
    setRate(next) {
      mark(time());
      rate = next;
      // Only videos whose owner allows it can change speed.
      player.setPlaybackRate(next).catch(() => {});
    },
    setVolume(volume, muted) {
      player.setVolume(volume).catch(() => {});
      player.setMuted(muted).catch(() => {});
    },
    destroy: () => void player.destroy().catch(() => {}),
  };
};


const twitch: Setup = async (mount, url, emit, _fail, blocked) => {
  await loadScript('https://player.twitch.tv/js/embed/v1.js');

  const Twitch = (window as any).Twitch;
  const video = /^\/videos\/(\d+)/.exec(url.pathname)?.[1];

  const player = new Twitch.Player(mount, {
    ...(video ? { video } : { channel: url.pathname.split('/')[1] }),
    parent: [location.hostname],
    width: '100%',
    height: '100%',
    autoplay: false,
  });

  await new Promise<void>((resolve) =>
    player.addEventListener(Twitch.Player.READY, resolve),
  );


  // PLAY arrives before PLAYING. Keep the room's pause correction from
  // interrupting a viewer who has just pressed the native resume button.
  player.addEventListener(Twitch.Player.PLAY, () => emit('buffering', true));

  player.addEventListener(Twitch.Player.PLAYING, () => emit('playing'));

  player.addEventListener(Twitch.Player.PLAYBACK_BLOCKED, blocked);

  if (video) {
    // The shared engine suppresses echoes of seeks initiated by room synchronization.
    player.addEventListener(Twitch.Player.SEEK, () => emit(player.isPaused() ? 'paused' : 'playing'));
  }
  player.addEventListener(Twitch.Player.PAUSE, () => emit('paused', true));
  player.addEventListener(Twitch.Player.ENDED, () => emit('ended'));

  return {
    play: () => player.play(),
    pause: () => player.pause(),
    seek: (seconds) => { if (video) player.seek(seconds); },
    time: () => player.getCurrentTime(),

    // A live channel has no length.
    duration: () => (video ? player.getDuration() : Infinity),

    setVolume(volume, muted) {
      player.setVolume(volume);
      player.setMuted(muted);
    },

    destroy() {
      mount.replaceChildren();
    },
  };
};


async function resolveFacebookUrl(url: string): Promise<string> {
  const response = await fetch('/api/facebook/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(10_000),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok || typeof data?.url !== 'string') {
    throw new Error(data?.error || 'Could not resolve this Facebook Reel.');
  }

  return data.url;
}

let facebookInitialized = false;
let facebookCount = 0;
const facebook: Setup = async (mount, url, emit, fail) => {
  await loadScript('https://connect.facebook.net/en_US/sdk.js');

  const FB = (window as any).FB;

  if (!facebookInitialized) {
    FB.init({ xfbml: false, version: 'v27.0' });
    facebookInitialized = true;
  }

  const isShareLink = /^\/share\/r\/[^/]+\/?$/i.test(url.pathname);

  const resolvedUrl = isShareLink
    ? await resolveFacebookUrl(url.href)
    : url.href;

  const id = `fb-video-${++facebookCount}`;
  const holder = document.createElement('div');
  holder.id = id;
  holder.className = 'fb-video';
  holder.dataset.href = resolvedUrl;
  holder.dataset.width = 'auto';
  holder.dataset.controls = 'false';
  holder.dataset.allowfullscreen = 'true';
  mount.append(holder);

  // Keep the rest of your existing Facebook player initialization here.
  const player = await new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The player could not load.')), 20_000);
    FB.Event.subscribe('xfbml.ready', (message: { type: string; id: string; instance: any }) => {
      if (message.type !== 'video' || message.id !== id) return;
      clearTimeout(timer);
      resolve(message.instance);
    });
    FB.XFBML.parse(mount);
  });
  player.subscribe('startedPlaying', () => emit('playing'));
  player.subscribe('paused', () => emit('paused'));
  player.subscribe('finishedPlaying', () => emit('ended'));
  player.subscribe('startedBuffering', () => emit('buffering'));
  player.subscribe('finishedBuffering', () => emit('playing'));
  player.subscribe('error', () =>
    fail('This Facebook video is private, removed, or can’t play on other websites.'),
  );
  return {
    play: () => player.play(),
    pause: () => player.pause(),
    seek: (seconds) => player.seek(seconds),
    time: () => player.getCurrentPosition(),
    duration: () => player.getDuration(),
    setVolume(volume, muted) {
      player.setVolume(volume);
      if (muted) player.mute();
      else player.unmute();
    },
    destroy: () => mount.replaceChildren(),
  };
};
/* eslint-enable @typescript-eslint/no-explicit-any */


type SyncedSite = SyncedEmbed['site'];

const sites: Record<SyncedSite, Setup> = {
  dailymotion,
  vimeo,
  facebook,
  twitch,
};
const STATES: Record<Status, number> = {
  idle: YT_STATE.CUED,
  playing: YT_STATE.PLAYING,
  buffering: YT_STATE.BUFFERING,
  paused: YT_STATE.PAUSED,
  ended: YT_STATE.ENDED,
};

export async function createEmbedEngine(
  host: HTMLElement,
  embed: SyncedEmbed,
  on: {
    ready: (engine: YouTubeEngine) => void;
    // A YT_STATE value; `automatic` when the change is our own doing rather than the viewer's.
    state: (state: number, automatic: boolean) => void;
    error: (message: string) => void;
    twitchBlocked?: () => void;
  },
  signal?: AbortSignal,
): Promise<YouTubeEngine> {
  const mount = document.createElement('div');
  mount.className = 'embed-frame ' + embed.site + '-frame';
  host.replaceChildren(mount);
  let status: Status = 'idle',
    rate = 1,
    sought = { position: 0, at: 0 },
    pausePending = false,
    pending: { promise: Promise<void>; done: (ok: boolean, error?: Error) => void; timer: number } | null = null;
  const emit = (next: Status, nativeToggle = false) => {
    // A recent seek only suppresses position echoes, not a native Twitch
    // toggle. A pending play must not swallow an explicit pause either.
    const automatic = nativeToggle
      ? next === 'paused' ? pausePending : !!pending
      : !!pending || Date.now() - sought.at < 1500 || (pausePending && next === 'paused');
    status = next;
    if (next === 'paused') pausePending = false;
    if (next === 'playing') pending?.done(true);
    on.state(STATES[next], automatic);
    if (nativeToggle && next === 'paused') pending?.done(false);
  };
  const playbackBlocked = () => {
    if (!pending || signal?.aborted) return;
    status = 'paused';
    pending.done(false, new DOMException('Tap Play in Twitch', 'TwitchPlaybackBlocked'));
    on.twitchBlocked?.();
  };
  const site = await sites[embed.site](mount, new URL(embed.url), emit, (message) => {
    pending?.done(false);
    on.error(message);
  }, playbackBlocked);
  if (signal?.aborted) {
    site.destroy();
    throw new DOMException('Player was removed.', 'AbortError');
  }
  const engine: YouTubeEngine = {
    nudges: false,
    ready: () => true,
    syncing: () => !!pending || status === 'buffering' || Date.now() - sought.at < 2000,
    duration: () => {
      const duration = site.duration();
      return duration > 0 ? duration : NaN;
    },
    seekable: () => null,
    // A player can report where it was for a moment after being moved.
    time: () => (Date.now() - sought.at < 1500 ? sought.position : site.time()),
    seek(seconds) {
      sought = { position: seconds, at: Date.now() };
      site.seek(seconds);
    },
    rate: () => rate,
    setRate(next) {
      rate = next;
      site.setRate?.(next);
    },
    paused: () => status !== 'playing' && status !== 'buffering',
    ended: () => status === 'ended',
    play() {
      if (pending) return pending.promise;
      if (status === 'playing') return Promise.resolve();
      pausePending = false;
      let resolve!: () => void, reject!: (error: Error) => void;
      const promise = new Promise<void>((a, b) => {
        resolve = a;
        reject = b;
      });
      // These players don't all say when the browser refuses to start them.
      const check = () => {
        if (!pending) return;
        if (status === 'buffering') pending.timer = window.setTimeout(check, 8000);
        else if (embed.site === 'twitch' && status !== 'playing') playbackBlocked();
        else pending.done(status === 'playing');
      };
      pending = {
        promise,
        timer: window.setTimeout(check, embed.site === 'twitch' ? 3000 : 8000),
        done(ok, error) {
          if (pending) clearTimeout(pending.timer);
          pending = null;
          if (ok) resolve();
          else reject(error ?? new Error('Playback was blocked.'));
        },
      };
      Promise.resolve(site.play()).catch(() => pending?.done(false));
      return promise;
    },
    pause() {
      pausePending = status === 'playing' || status === 'buffering';
      pending?.done(false);
      site.pause();
    },
    setVolume: (volume, muted) => site.setVolume(volume, muted),
    destroy() {
      pending?.done(false);
      site.destroy();
      mount.remove();
    },
  };
  on.ready(engine);
  return engine;
}
