import 'dotenv/config';
import { createApp } from './src/app.ts';
import { dataStore } from './src/dataStore.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = (process.env.HOST || '127.0.0.1').trim();

const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log(
    `CherryChic Beauty & Fragrance Lab listening on http://${HOST}:${PORT} (db: ${dataStore.getDatabasePath()})`
  );
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[CherryChic] Received ${signal}, closing HTTP server and SQLite WAL...`);

  const forceTimer = setTimeout(() => {
    console.error('[CherryChic] Forced shutdown after 5s timeout.');
    process.exit(1);
  }, 5000);
  forceTimer.unref();

  server.close(() => {
    try {
      dataStore.close();
      console.log('[CherryChic] Shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[CherryChic] Error closing database:', err);
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
