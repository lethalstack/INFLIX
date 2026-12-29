import { getAuthDb, closeAuthDb } from '../backend/src/database/db.js';
import { moderate } from '../backend/src/world/moderation.js';
try {
  getAuthDb();
  console.log(JSON.stringify(await moderate(process.argv[2] || 'queue', process.argv[3])));
} finally {
  closeAuthDb();
}
