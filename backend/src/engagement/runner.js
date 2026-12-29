import { checkDelivery, mailConfig, mailTick } from './worker.js';

export function startEngagement(env = process.env) {
  const config = mailConfig(env);
  if (!config) return;
  let stopped = false;
  let timer;
  async function tick() {
    try {
      await mailTick(config);
      if (!stopped) await checkDelivery(config);
    } catch {
      console.error('Engagement worker cycle failed');
    } finally {
      if (!stopped) timer = setTimeout(tick, 15000);
    }
  }
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
