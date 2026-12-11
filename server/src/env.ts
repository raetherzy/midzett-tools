import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

/** Minimal .env loader (KEY=VALUE, # comments, quoted values). */
function loadDotEnv(file: string): void {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(path.join(REPO_ROOT, '.env'));
loadDotEnv(path.join(SERVER_ROOT, '.env'));

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const DATA_DIR = process.env.MIDZETT_DATA_DIR
  ? path.resolve(process.env.MIDZETT_DATA_DIR)
  : path.join(REPO_ROOT, 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const env = {
  port: int(process.env.PORT, 8787),
  host: process.env.HOST ?? '0.0.0.0',
  servingMode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
  masterKey: process.env.MASTER_KEY ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  owoBotId: process.env.OWO_BOT_ID ?? '408785106942164992',
  allowRegister: (process.env.ALLOW_REGISTER ?? 'true') !== 'false',
  sessionDays: int(process.env.SESSION_DAYS, 30),
  webOrigin: process.env.WEB_ORIGIN ?? '',
  logRetentionDays: int(process.env.LOG_RETENTION_DAYS, 14),
  snapshotRetentionDays: int(process.env.SNAPSHOT_RETENTION_DAYS, 30),
};

export const WEB_DIST = path.join(REPO_ROOT, 'web', 'dist');
