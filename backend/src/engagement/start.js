import { startEngagement } from './runner.js';

if (!startEngagement()) throw Error('Engagement worker disabled.');
