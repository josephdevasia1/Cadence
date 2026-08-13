/**
 * Wipes your Cadence data back to a clean slate.
 *   npm run reset            — clears sessions, reflections, misses, badges
 *   npm run reset -- --all   — also removes connected calendars and settings
 */
import { rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dbPath = join(__dirname, '..', 'data', 'cadence.db');
const wipeEverything = process.argv.includes('--all');

if (!existsSync(dbPath)) {
  console.log('Nothing to reset — no database yet.');
  process.exit(0);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(
  wipeEverything
    ? 'This deletes ALL Cadence data including connected calendars. Type "yes" to continue: '
    : 'This deletes your sessions, reflections and badges (calendars stay). Type "yes" to continue: '
);
rl.close();

if (answer.trim().toLowerCase() !== 'yes') {
  console.log('Cancelled — nothing was changed.');
  process.exit(0);
}

if (wipeEverything) {
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
  console.log('Everything cleared. Start the app to begin fresh.');
} else {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    DELETE FROM reflections;
    DELETE FROM misses;
    DELETE FROM sessions;
    DELETE FROM rewards;
    DELETE FROM notifications;
  `);
  console.log('Sessions, reflections and badges cleared. Calendars and settings kept.');
}
