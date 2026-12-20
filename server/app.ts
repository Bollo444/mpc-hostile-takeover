import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { MAX_PLAYERS } from '../shared/contracts';
import type { ClientMessage, ServerMessage } from '../shared/protocol';
import { sanitizeRoom } from '../shared/protocol';
import { Room } from './room';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

type AliveSocket = WebSocket & { isAlive?: boolean; missedPings?: number };

export interface GameServerOptions {
  port?: number;
  host?: string;
  serveStatic?: boolean;
  distDir?: string;
  quiet?: boolean;
}

export interface GameServerHandle {
  port: number;
  httpServer: http.Server;
  wss: WebSocketServer;
  rooms: Map<string, Room>;
  close: () => Promise<void>;
}

export async function createGameServer(options: GameServerOptions = {}): Promise<GameServerHandle> {
  const port = options.port ?? 8799;
  const host = options.host ?? '0.0.0.0';
  const serveStatic = options.serveStatic ?? false;
  const distDir = path.resolve(options.distDir ?? path.join(PROJECT_ROOT, 'dist'));
  const rooms = new Map<string, Room>();

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/healthz') {
      let players = 0;
      for (const room of rooms.values()) players += room.players.size;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, players }));
      return;
    }

    if (!serveStatic) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found. The game client runs on the Vite dev server in development.');
      return;
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    if (pathname === '/' || !path.extname(pathname)) pathname = '/index.html';
    const filePath = path.resolve(distDir, '.' + pathname);
    if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, data) => {
      if (err) {
        // SPA fallback for extension-less routes.
        if (!path.extname(pathname)) {
          fs.readFile(path.join(distDir, 'index.html'), (err2, html) => {
            if (err2) {
              res.writeHead(404, { 'content-type': 'text/plain' });
              res.end('Build the client first with "npm run build".');
              return;
            }
            res.writeHead(200, { 'content-type': MIME['.html']!, 'cache-control': 'no-cache' });
            res.end(html);
          });
          return;
        }
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'cache-control': cache,
        'x-content-type-options': 'nosniff',
      });
      res.end(data);
    });
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', (rawWs) => {
    const ws = rawWs as AliveSocket;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
      ws.missedPings = 0;
    });

    let room: Room | null = null;
    let playerId: string | null = null;

    const send = (message: ServerMessage) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    };

    ws.on('message', (data) => {
      let message: ClientMessage;
      try {
        const parsed: unknown = JSON.parse(String(data));
        if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') return;
        message = parsed as ClientMessage;
      } catch {
        return;
      }

      if (!room || !playerId) {
        if (message.type !== 'join') {
          send({ type: 'error', message: 'Join a room first.' });
          return;
        }
        const code = sanitizeRoom(message.room);
        let targetRoom = rooms.get(code);
        let created = false;
        if (!targetRoom) {
          targetRoom = new Room(code);
          rooms.set(code, targetRoom);
          created = true;
        }
        if (targetRoom.players.size >= MAX_PLAYERS) {
          send({ type: 'error', message: `Room ${code} is full (${MAX_PLAYERS} agents max). Try another room code.` });
          if (created) {
            targetRoom.dispose();
            rooms.delete(code);
          }
          return;
        }
        const id = randomUUID().slice(0, 8);
        const result = targetRoom.addPlayer(id, message.name, send, message.agentId);
        if ('error' in result) {
          send({ type: 'error', message: result.error });
          if (created && targetRoom.players.size === 0) {
            targetRoom.dispose();
            rooms.delete(code);
          }
          return;
        }
        room = targetRoom;
        playerId = id;
        return;
      }

      room.handleMessage(playerId, message);
    });

    ws.on('close', () => {
      if (!room || !playerId) return;
      const currentRoom: Room = room;
      currentRoom.removePlayer(playerId);
      if (currentRoom.players.size === 0) {
        currentRoom.dispose();
        rooms.delete(currentRoom.code);
      }
      room = null;
      playerId = null;
    });

    ws.on('error', () => {
      // 'close' handles cleanup. Swallow socket errors so the hub stays alive.
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const ws = client as AliveSocket;
      if (ws.isAlive === false) {
        ws.missedPings = (ws.missedPings ?? 0) + 1;
        if (ws.missedPings >= 2) {
          ws.terminate();
          continue;
        }
      } else {
        ws.missedPings = 0;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15_000);
  heartbeat.unref?.();

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      httpServer.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port, host);
  });

  const address = httpServer.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  return {
    port: actualPort,
    httpServer,
    wss,
    rooms,
    close: async () => {
      clearInterval(heartbeat);
      for (const room of rooms.values()) room.dispose();
      rooms.clear();
      await new Promise<void>((resolve) => {
        for (const client of wss.clients) client.terminate();
        wss.close(() => resolve());
      });
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
        // Close idle keep-alive sockets so shutdown never hangs.
        httpServer.closeAllConnections?.();
      });
    },
  };
}
