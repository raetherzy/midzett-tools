import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, env } from './env.js';
import { normalizeConfig, normalizeStats, type AccountConfig, type AccountStats } from './types.js';
import { randomId } from './crypto.js';

const dbPath = process.env.MIDZETT_DB ?? path.join(DATA_DIR, 'midzett.db');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    username_lower TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    guild_id TEXT NOT NULL DEFAULT '',
    config TEXT NOT NULL,
    stats TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'stopped',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

  CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    cash INTEGER NOT NULL DEFAULT 0,
    hunts INTEGER NOT NULL DEFAULT 0,
    battles INTEGER NOT NULL DEFAULT 0,
    wagered INTEGER NOT NULL DEFAULT 0,
    net INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_snapshots_account_ts ON snapshots(account_id, ts);

  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    level TEXT NOT NULL,
    module TEXT NOT NULL,
    message TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_logs_account_ts ON logs(account_id, ts);
`);

export interface UserRecord {
  id: string;
  username: string;
  password: string;
  createdAt: number;
}

export interface AccountRecord {
  id: string;
  userId: string;
  name: string;
  token: string;
  channelId: string;
  guildId: string;
  config: AccountConfig;
  stats: AccountStats;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export interface SnapshotRecord {
  ts: number;
  cash: number;
  hunts: number;
  battles: number;
  wagered: number;
  net: number;
}

export interface LogRecord {
  id: number;
  ts: number;
  level: string;
  module: string;
  message: string;
}

const now = () => Date.now();

/* -------------------------------------------------------------------- users */

export function createUser(username: string, passwordHash: string): UserRecord {
  const id = randomId('usr_');
  const ts = now();
  db.prepare(
    'INSERT INTO users (id, username, username_lower, password, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, username, username.toLowerCase(), passwordHash, ts);
  return { id, username, password: passwordHash, createdAt: ts };
}

interface UserRow {
  id: string;
  username: string;
  password: string;
  created_at: number;
}

function mapUser(row: UserRow | undefined): UserRecord | null {
  if (!row) return null;
  return { id: String(row.id), username: String(row.username), password: String(row.password), createdAt: Number(row.created_at) };
}

export function findUserByUsername(username: string): UserRecord | null {
  const row = db.prepare('SELECT id, username, password, created_at FROM users WHERE username_lower = ?').get(
    username.toLowerCase(),
  ) as UserRow | undefined;
  return mapUser(row);
}

export function findUserById(id: string): UserRecord | null {
  const row = db
    .prepare('SELECT id, username, password, created_at FROM users WHERE id = ?')
    .get(id) as UserRow | undefined;
  return mapUser(row);
}

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

/* ----------------------------------------------------------------- accounts */

interface AccountRow {
  id: string;
  user_id: string;
  name: string;
  token: string;
  channel_id: string;
  guild_id: string;
  config: string;
  stats: string;
  status: string;
  created_at: number;
  updated_at: number;
}

function mapAccount(row: AccountRow | undefined): AccountRecord | null {
  if (!row) return null;
  let config: AccountConfig;
  let stats: AccountStats;
  try {
    config = normalizeConfig(JSON.parse(String(row.config)));
  } catch {
    config = normalizeConfig({});
  }
  try {
    stats = normalizeStats(JSON.parse(String(row.stats)));
  } catch {
    stats = normalizeStats({});
  }
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    token: String(row.token),
    channelId: String(row.channel_id),
    guildId: String(row.guild_id ?? ''),
    config,
    stats,
    status: String(row.status),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function listAccounts(userId: string): AccountRecord[] {
  const rows = db
    .prepare('SELECT * FROM accounts WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId) as unknown as AccountRow[];
  return rows.map((row) => mapAccount(row)!).filter(Boolean);
}

export function findAccount(id: string): AccountRecord | null {
  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
  return mapAccount(row);
}

export function findAccountForUser(id: string, userId: string): AccountRecord | null {
  const row = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, userId) as
    | AccountRow
    | undefined;
  return mapAccount(row);
}

export function createAccount(input: {
  userId: string;
  name: string;
  token: string;
  channelId: string;
  guildId?: string;
  config?: AccountConfig;
  status?: string;
}): AccountRecord {
  const id = randomId('acc_');
  const ts = now();
  const config = normalizeConfig(input.config ?? {});
  const stats = normalizeStats({});
  db.prepare(
    `INSERT INTO accounts (id, user_id, name, token, channel_id, guild_id, config, stats, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.name,
    input.token,
    input.channelId,
    input.guildId ?? '',
    JSON.stringify(config),
    JSON.stringify(stats),
    input.status ?? 'stopped',
    ts,
    ts,
  );
  return findAccount(id)!;
}

export function updateAccountFields(
  id: string,
  fields: Partial<Pick<AccountRecord, 'name' | 'token' | 'channelId' | 'guildId'>>,
): void {
  const sets: string[] = [];
  const values: Array<string | number> = [];
  if (fields.name !== undefined) {
    sets.push('name = ?');
    values.push(fields.name);
  }
  if (fields.token !== undefined) {
    sets.push('token = ?');
    values.push(fields.token);
  }
  if (fields.channelId !== undefined) {
    sets.push('channel_id = ?');
    values.push(fields.channelId);
  }
  if (fields.guildId !== undefined) {
    sets.push('guild_id = ?');
    values.push(fields.guildId);
  }
  if (!sets.length) return;
  sets.push('updated_at = ?');
  values.push(now());
  values.push(id);
  db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
}

export function saveAccountConfig(id: string, config: AccountConfig): void {
  db.prepare('UPDATE accounts SET config = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(config),
    now(),
    id,
  );
}

export function saveAccountStats(id: string, stats: AccountStats): void {
  db.prepare('UPDATE accounts SET stats = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(stats),
    now(),
    id,
  );
}

export function setAccountStatus(id: string, status: string): void {
  db.prepare('UPDATE accounts SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), id);
}

export function deleteAccount(id: string): void {
  db.prepare('DELETE FROM snapshots WHERE account_id = ?').run(id);
  db.prepare('DELETE FROM logs WHERE account_id = ?').run(id);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
}

/* ---------------------------------------------------------------- snapshots */

export function addSnapshot(accountId: string, stats: AccountStats): void {
  db.prepare(
    'INSERT INTO snapshots (account_id, ts, cash, hunts, battles, wagered, net) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    accountId,
    now(),
    Math.round(stats.cash),
    Math.round(stats.hunts),
    Math.round(stats.battles),
    Math.round(stats.gambling.wagered),
    Math.round(stats.gambling.net),
  );
}

export function listSnapshots(accountId: string, sinceTs: number): SnapshotRecord[] {
  const rows = db
    .prepare(
      'SELECT ts, cash, hunts, battles, wagered, net FROM snapshots WHERE account_id = ? AND ts >= ? ORDER BY ts ASC',
    )
    .all(accountId, sinceTs) as unknown as Array<Record<string, number>>;
  return rows.map((row) => ({
    ts: Number(row.ts),
    cash: Number(row.cash),
    hunts: Number(row.hunts),
    battles: Number(row.battles),
    wagered: Number(row.wagered),
    net: Number(row.net),
  }));
}

export function pruneSnapshots(accountId: string, olderThanMs: number): void {
  db.prepare('DELETE FROM snapshots WHERE account_id = ? AND ts < ?').run(accountId, olderThanMs);
}

/* --------------------------------------------------------------------- logs */

export function insertLogs(
  accountId: string,
  entries: Array<{ ts: number; level: string; module: string; message: string }>,
): void {
  if (!entries.length) return;
  const stmt = db.prepare('INSERT INTO logs (account_id, ts, level, module, message) VALUES (?, ?, ?, ?, ?)');
  for (const entry of entries) {
    stmt.run(accountId, entry.ts, entry.level, entry.module, entry.message.slice(0, 2000));
  }
}

export function listLogs(accountId: string, limit = 200): LogRecord[] {
  const rows = db
    .prepare('SELECT id, ts, level, module, message FROM logs WHERE account_id = ? ORDER BY id DESC LIMIT ?')
    .all(accountId, Math.min(1000, Math.max(1, limit))) as unknown as Array<Record<string, unknown>>;
  return rows
    .map((row) => ({
      id: Number(row.id),
      ts: Number(row.ts),
      level: String(row.level),
      module: String(row.module),
      message: String(row.message),
    }))
    .reverse();
}

export function pruneLogs(olderThanMs: number): void {
  db.prepare('DELETE FROM logs WHERE ts < ?').run(olderThanMs);
}

export function pruneAll(): void {
  const cutoffLogs = now() - env.logRetentionDays * 86_400_000;
  const cutoffSnapshots = now() - env.snapshotRetentionDays * 86_400_000;
  pruneLogs(cutoffLogs);
  db.prepare('DELETE FROM snapshots WHERE ts < ?').run(cutoffSnapshots);
}
