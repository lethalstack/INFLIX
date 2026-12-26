import { useEffect, type Dispatch, type SetStateAction } from 'react';

// Re-fetch only the current authorized slice, including after a reconnect.
export function useWorldUpdates(
  account: string,
  section: string,
  refresh: Dispatch<SetStateAction<number>>,
) {
  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    const { signal } = controller;
    let retry: number, pending: number, watchdog: number;
    let failures = 0;
    let connectedBefore = false;
    function update() {
      if (document.hidden) return;
      clearTimeout(pending);
      pending = window.setTimeout(() => refresh((n) => n + 1), section === 'Connections' ? 0 : 60);
    }
    async function listen() {
      let retryAfter = 0;
      const stream = new AbortController();
      const cancel = () => stream.abort();
      signal.addEventListener('abort', cancel);
      try {
        // A silent connection can stall before response headers arrive.
        watchdog = window.setTimeout(cancel, 35000);
        const response = await fetch('/api/world', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'listen', account, section }),
          signal: stream.signal,
        });
        clearTimeout(watchdog);
        if (response.status === 429)
          retryAfter = (Number(response.headers.get('Retry-After')) || 10) * 1000;
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get('content-type')?.includes('text/plain')
        )
          throw Error();
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!signal.aborted) {
          watchdog = window.setTimeout(cancel, 35000);
          const { value, done } = await reader.read();
          clearTimeout(watchdog);
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop()!;
          if (lines.includes('change') || (connectedBefore && lines.includes('ready'))) update();
          if (lines.includes('ready')) {
            connectedBefore = true;
            failures = 0;
          }
        }
      } catch {
        failures++;
      } finally {
        clearTimeout(watchdog);
        signal.removeEventListener('abort', cancel);
        if (!signal.aborted)
          retry = window.setTimeout(listen, retryAfter || Math.min(15000, 1000 * 2 ** Math.min(failures, 4)));
      }
    }
    retry = window.setTimeout(listen, 180);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    return () => {
      controller.abort();
      clearTimeout(retry);
      clearTimeout(pending);
      clearTimeout(watchdog);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
    };
  }, [account, section, refresh]);
}
