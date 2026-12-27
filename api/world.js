import { waitUntil } from '@vercel/functions';
import { worldHandler } from '../backend/src/world/http.js';

export default function handler(req, res) {
  return worldHandler(req, res, { defer: waitUntil });
}
