import { checkDelivery, mailConfig, mailTick } from './worker.js';

const config = mailConfig();
if (!config) throw Error('Engagement worker disabled.');
async function tick() {
  try {
    await mailTick(config);
    await checkDelivery(config);
  } catch {
    console.error('Engagement worker cycle failed');
  } finally {
    setTimeout(tick, 15000);
  }
}
await tick();
