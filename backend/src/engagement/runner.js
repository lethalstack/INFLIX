import {count,health} from '../admin/metrics.js';
import { checkDelivery, mailConfig, mailTick } from './worker.js';

export function startEngagement(env = process.env) {
  const config = mailConfig(env);
  if (!config) return;
  let last = 0;
  let stopped = false;
  let timer;
  async function tick() {
    try {
      await mailTick(config);
      if (!stopped) await checkDelivery(config);
      if(Date.now()-last>120000){health('Email worker','Running');last=Date.now()}
    } catch {
      count('error:email cycle');health('Email worker','Cycle failed');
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
