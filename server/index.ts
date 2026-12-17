import { createGameServer } from './app';

const port = Number(process.env.PORT ?? 8799);
const serveStatic = process.env.NODE_ENV === 'production';

const handle = await createGameServer({ port, serveStatic });
const mode = serveStatic ? 'production (serving built client)' : 'development (WebSocket API only)';
console.log(`[mpc] Hostile Takeover server listening on http://localhost:${handle.port} — ${mode}`);
if (!serveStatic) console.log('[mpc] Open the Vite dev server (default http://localhost:5188) to play.');

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
