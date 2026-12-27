import { useRef, useEffect, useState, useSyncExternalStore } from 'react';
import { chosenFile, chosenLocal, onLocalChange } from './localFiles';
import { pullMedia, serveMedia } from './mediaRelay';
import type { Media } from './types';

// One temporary decoder at a time. Several parallel videos exhaust mobile decoders.
const frames = new WeakMap<File, Promise<Blob>>();
let decoding = Promise.resolve();
function thumbnail(url: string) {
  const file = chosenFile(url);
  if (!file) return Promise.reject(Error('File unavailable'));
  const cached = frames.get(file);
  if (cached) return cached;
  const result = decoding.then(
    () =>
      new Promise<Blob>((resolve, reject) => {
        const video = document.createElement('video');
        const timer = window.setTimeout(fail, 8000);
        function close() {
          clearTimeout(timer);
          video.onloadedmetadata = video.onseeked = video.onloadeddata = video.onerror = null;
          video.removeAttribute('src');
          video.load();
        }
        function fail() {
          close();
          reject(Error('No video frame'));
        }
        video.muted = video.playsInline = true;
        video.preload = 'auto';
        video.onerror = fail;
        video.onloadedmetadata = () => {
          if (Number.isFinite(video.duration))
            video.currentTime = Math.min(2, video.duration * 0.15);
        };
        video.onloadeddata = video.onseeked = () => {
          if (video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight)
            return;
          const canvas = document.createElement('canvas');
          canvas.width = 192;
          canvas.height = 108;
          const scale = Math.max(
            canvas.width / video.videoWidth,
            canvas.height / video.videoHeight,
          );
          const w = video.videoWidth * scale,
            h = video.videoHeight * scale;
          canvas.getContext('2d')!.drawImage(video, (192 - w) / 2, (108 - h) / 2, w, h);
          close();
          canvas.toBlob((blob) => (blob ? resolve(blob) : fail()), 'image/jpeg', 0.78);
        };
        video.src = chosenLocal(url) || '';
      }),
  );
  frames.set(file, result);
  decoding = result.then(
    () => {},
    () => {
      frames.delete(file);
    },
  );
  return result;
}

// Only the owner answers, even when the queue is closed or another item is playing.
export function useQueueThumbnails(playlist: Media[], me: string) {
  const items = useRef(playlist);
  items.current = playlist;
  useEffect(
    () =>
      serveMedia('poster', null, async ({ id }) => {
        const item = items.current.find((m) => m.id === id);
        if (
          !item ||
          item.by !== me ||
          item.kind !== 'video' ||
          item.adult ||
          !item.url.startsWith('local:')
        )
          throw Error('Thumbnail unavailable');
        return (await thumbnail(item.url)).arrayBuffer();
      }),
    [me],
  );
}

export function QueueThumbnail({ media }: { media: Media }) {
  const src = useSyncExternalStore(onLocalChange, () => chosenLocal(media.url));
  const target = useRef<HTMLImageElement>(null);
  const [image, setImage] = useState('');
  useEffect(() => {
    let object = '',
      timer = 0,
      retries = 0;
    const controller = new AbortController();
    const load = async () => {
      try {
        const blob = src
          ? await thumbnail(media.url)
          : new Blob(
              [
                await pullMedia(
                  {
                    kind: 'poster',
                    id: media.id,
                    start: 0,
                    length: 65536,
                  },
                  controller.signal,
                ),
              ],
              { type: 'image/jpeg' },
            );
        if (!controller.signal.aborted) setImage((object = URL.createObjectURL(blob)));
      } catch {
        if (!controller.signal.aborted && retries++ < 3)
          timer = window.setTimeout(load, 1500 * retries);
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        void load();
      }
    });
    observer.observe(target.current!);
    return () => {
      observer.disconnect();
      controller.abort();
      clearTimeout(timer);
      if (object) URL.revokeObjectURL(object);
    };
  }, [src, media.id, media.url]);
  return <img ref={target} alt="" style={{ opacity: image ? 1 : 0 }} src={image || undefined} />;
}
