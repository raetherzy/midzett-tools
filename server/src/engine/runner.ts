import {
  addSnapshot,
  db,
  insertLogs,
  listAccounts,
  saveAccountStats,
  setAccountStatus,
  type AccountRecord,
} from '../db.js';
import { decryptSecret } from '../crypto.js';
import type { AccountConfig } from '../types.js';
import { Session, type LogEntry, type RunnerStatus } from './session.js';
import type { Hub } from '../realtime/hub.js';

interface BufferedLog extends LogEntry {
  accountId: string;
}

export class RunnerManager {
  private sessions = new Map<string, Session>();
  private logBuffer: BufferedLog[] = [];
  private saveTimers = new Map<string, NodeJS.Timeout>();
  private flushTimer: NodeJS.Timeout;

  constructor(private readonly hub: Hub) {
    this.flushTimer = setInterval(() => this.flushLogs(), 2000);
  }

  /** Start every account that has autoStart enabled. */
  boot(): void {
    let delay = 800;
    const rows = db.prepare('SELECT DISTINCT user_id FROM accounts').all() as unknown as Array<{ user_id: string }>;
    for (const row of rows) {
      for (const account of listAccounts(String(row.user_id))) {
        if (!account.config.general.autoStart) continue;
        const startAt = delay;
        delay += 2500;
        setTimeout(() => {
          void this.start(account).catch((error) => {
            console.error(`[runner] auto-start failed for ${account.name}:`, error);
          });
        }, startAt);
      }
    }
  }

  get(accountId: string): Session | undefined {
    return this.sessions.get(accountId);
  }

  snapshotFor(accountId: string): ReturnType<Session['snapshotPayload']> | null {
    const session = this.sessions.get(accountId);
    return session ? session.snapshotPayload() : null;
  }

  async start(account: AccountRecord): Promise<void> {
    const existing = this.sessions.get(account.id);
    if (existing) {
      if (existing.status === 'online' || existing.status === 'connecting' || existing.status === 'paused' || existing.status === 'captcha') {
        return;
      }
      existing.dispose();
      this.sessions.delete(account.id);
    }

    let token: string;
    try {
      token = decryptSecret(account.token);
    } catch (error: any) {
      setAccountStatus(account.id, 'error');
      this.pushLog(account.id, account.userId, {
        ts: Date.now(),
        level: 'error',
        module: 'SYSTEM',
        message: `Cannot decrypt token: ${error?.message ?? error}. Re-save the token in the dashboard.`,
      });
      this.hub.broadcastStatus(account.userId, account.id, 'error', 'Token cannot be decrypted');
      return;
    }

    const session = new Session(
      {
        accountId: account.id,
        userId: account.userId,
        name: account.name,
        token,
        channelId: account.channelId,
        config: account.config,
        stats: account.stats,
      },
      {
        onStatus: (s, status, detail) => {
          setAccountStatus(s.accountId, status);
          this.hub.broadcastStatus(s.userId, s.accountId, status, detail);
        },
        onStats: (s) => this.hub.broadcastStats(s.userId, s.accountId, s.snapshotPayload()),
        onLog: (s, entry) => this.pushLog(s.accountId, s.userId, entry),
        onCaptcha: (s, captcha) => this.hub.broadcastCaptcha(s.userId, s.accountId, captcha),
        onSnapshot: (s) => {
          try {
            addSnapshot(s.accountId, s.stats);
          } catch (error) {
            console.error('[runner] snapshot failed', error);
          }
        },
        onDirty: (s) => this.scheduleSave(s.accountId, s),
      },
    );

    this.sessions.set(account.id, session);
    await session.start();
  }

  async stop(accountId: string): Promise<void> {
    const session = this.sessions.get(accountId);
    if (!session) return;
    await session.stop();
    this.sessions.delete(accountId);
    this.scheduleSave(accountId, session, true);
  }

  async restart(account: AccountRecord): Promise<void> {
    const session = this.sessions.get(account.id);
    if (session) {
      await session.stop('Restarting');
      this.sessions.delete(account.id);
    }
    await this.start(account);
  }

  async remove(accountId: string): Promise<void> {
    const session = this.sessions.get(accountId);
    if (session) {
      await session.stop('Account deleted');
      session.dispose();
      this.sessions.delete(accountId);
    }
  }

  applyConfig(accountId: string, config: AccountConfig): void {
    const session = this.sessions.get(accountId);
    if (session) session.applyConfig(config);
  }

  updateMeta(accountId: string, fields: { name?: string; channelId?: string }): void {
    const session = this.sessions.get(accountId);
    if (!session) return;
    if (fields.name) session.name = fields.name;
    if (fields.channelId && fields.channelId !== session.channelId) {
      session.channelId = fields.channelId;
      void session.restart();
    }
  }

  sendManual(accountId: string, content: string): boolean {
    const session = this.sessions.get(accountId);
    if (!session) return false;
    session.sendManual(content);
    return true;
  }

  pause(accountId: string, paused: boolean): boolean {
    const session = this.sessions.get(accountId);
    if (!session) return false;
    session.setPaused(paused);
    return true;
  }

  resetGambling(accountId: string): boolean {
    const session = this.sessions.get(accountId);
    if (!session) return false;
    session.resetGambling();
    return true;
  }

  async resolveCaptcha(accountId: string, answer?: string): Promise<boolean> {
    const session = this.sessions.get(accountId);
    if (!session || !session.pendingCaptcha) return false;
    await session.resolveCaptcha(answer);
    return true;
  }

  shutdown(): void {
    clearInterval(this.flushTimer);
    for (const timer of this.saveTimers.values()) clearTimeout(timer);
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
  }

  statusFor(accountId: string, fallback: string): RunnerStatus | string {
    return this.sessions.get(accountId)?.status ?? fallback;
  }

  private pushLog(accountId: string, userId: string, entry: LogEntry): void {
    this.logBuffer.push({ ...entry, accountId });
    if (this.logBuffer.length > 500) this.flushLogs();
    this.hub.broadcastLog(userId, accountId, entry);
  }

  private flushLogs(): void {
    if (!this.logBuffer.length) return;
    const batch = this.logBuffer.splice(0, this.logBuffer.length);
    try {
      const grouped = new Map<string, BufferedLog[]>();
      for (const entry of batch) {
        const list = grouped.get(entry.accountId) ?? [];
        list.push(entry);
        grouped.set(entry.accountId, list);
      }
      for (const [accountId, entries] of grouped) {
        insertLogs(
          accountId,
          entries.map((entry) => ({
            ts: entry.ts,
            level: entry.level,
            module: entry.module,
            message: entry.message,
          })),
        );
      }
    } catch (error) {
      console.error('[runner] log flush failed', error);
    }
  }

  private scheduleSave(accountId: string, session: Session, immediate = false): void {
    if (immediate) {
      try {
        saveAccountStats(accountId, session.stats);
      } catch {
        /* ignore */
      }
      return;
    }
    if (this.saveTimers.has(accountId)) return;
    this.saveTimers.set(
      accountId,
      setTimeout(() => {
        this.saveTimers.delete(accountId);
        try {
          saveAccountStats(accountId, session.stats);
        } catch (error) {
          console.error('[runner] stats save failed', error);
        }
      }, 4000),
    );
  }
}
