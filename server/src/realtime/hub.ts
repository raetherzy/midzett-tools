import type { Server } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyJwt } from '../crypto.js';
import type { LogEntry, PendingCaptcha, RunnerStatus } from '../engine/session.js';

interface Client {
  ws: WebSocket;
  userId: string;
  alive: boolean;
}

interface StatsPayload {
  [key: string]: unknown;
}

function parseCookie(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const chunk of header.split(';')) {
    const index = chunk.indexOf('=');
    if (index < 0) continue;
    const key = chunk.slice(0, index).trim();
    const value = chunk.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export class Hub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<Client>();
  private statsTimers = new Map<string, NodeJS.Timeout>();
  private statsPending = new Map<string, { userId: string; payload: StatsPayload }>();

  constructor(private readonly snapshotsFor: (userId: string) => unknown[]) {}

  attach(server: Server): void {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (request: IncomingMessage, socket, head) => {
      if (!request.url || !request.url.startsWith('/ws')) {
        socket.destroy();
        return;
      }
      const url = new URL(request.url, 'http://localhost');
      const token = url.searchParams.get('token') ?? parseCookie(request.headers.cookie).mz_session;
      const payload = token ? verifyJwt(token) : null;
      if (!payload) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss!.handleUpgrade(request, socket, head, (ws) => {
        this.register(ws, payload.sub);
      });
    });

    const heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.alive = false;
        try {
          client.ws.ping();
        } catch {
          /* ignore */
        }
      }
    }, 30_000);

    this.wss.on('close', () => clearInterval(heartbeat));
  }

  private register(ws: WebSocket, userId: string): void {
    const client: Client = { ws, userId, alive: true };
    this.clients.add(client);

    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('close', () => this.clients.delete(client));
    ws.on('error', () => this.clients.delete(client));
    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(String(raw)) as { type?: string };
        if (message.type === 'ping') this.send(ws, { type: 'pong', ts: Date.now() });
      } catch {
        /* ignore malformed frames */
      }
    });

    this.send(ws, {
      type: 'hello',
      version: 1,
      serverTime: Date.now(),
      accounts: this.snapshotsFor(userId),
    });
  }

  private send(ws: WebSocket, payload: unknown): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* socket died mid-write */
    }
  }

  private broadcast(userId: string, payload: unknown): void {
    const data = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.userId !== userId) continue;
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      try {
        client.ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }

  broadcastStatus(userId: string, accountId: string, status: RunnerStatus, detail: string): void {
    this.broadcast(userId, { type: 'status', accountId, status, detail, ts: Date.now() });
  }

  broadcastStats(userId: string, accountId: string, payload: StatsPayload): void {
    this.statsPending.set(accountId, { userId, payload });
    if (this.statsTimers.has(accountId)) return;
    this.statsTimers.set(
      accountId,
      setTimeout(() => {
        this.statsTimers.delete(accountId);
        const pending = this.statsPending.get(accountId);
        if (!pending) return;
        this.statsPending.delete(accountId);
        this.broadcast(pending.userId, { type: 'stats', accountId, data: pending.payload });
      }, 800),
    );
  }

  broadcastLog(userId: string, accountId: string, entry: LogEntry): void {
    this.broadcast(userId, { type: 'log', accountId, entry });
  }

  broadcastCaptcha(userId: string, accountId: string, captcha: PendingCaptcha | null): void {
    this.broadcast(userId, { type: 'captcha', accountId, captcha });
  }

  broadcastAccountsChanged(userId: string): void {
    this.broadcast(userId, { type: 'accounts', accounts: this.snapshotsFor(userId) });
  }

  clientCount(): number {
    return this.clients.size;
  }

  close(): void {
    for (const timer of this.statsTimers.values()) clearTimeout(timer);
    for (const client of this.clients) {
      try {
        client.ws.close();
      } catch {
        /* ignore */
      }
    }
    this.wss?.close();
  }
}
