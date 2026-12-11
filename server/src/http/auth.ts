import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { signJwt, verifyJwt, verifyPassword, hashPassword } from '../crypto.js';
import {
  countUsers,
  createUser,
  db,
  findUserById,
  findUserByUsername,
  type UserRecord,
} from '../db.js';
import { env } from '../env.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRecord;
    }
  }
}

const COOKIE = 'mz_session';

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export function tokenFromRequest(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE] ?? null;
}

export function setSessionCookie(res: Response, userId: string, username: string): void {
  const token = signJwt(userId, username, env.sessionDays * 86_400);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: process.env.SECURE_COOKIES === 'true' ? 'none' : 'lax',
    secure: process.env.SECURE_COOKIES === 'true',
    maxAge: env.sessionDays * 86_400 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE, { path: '/' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = tokenFromRequest(req);
  const payload = token ? verifyJwt(token) : null;
  if (!payload) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const user = findUserById(payload.sub);
  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Session expired' });
    return;
  }
  req.user = user;
  next();
}

/* ------------------------------------------------------------ rate limiting */

const attempts = new Map<string, { count: number; resetAt: number }>();

function rateKey(req: Request, scope: string): string {
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  return `${scope}:${ip}`;
}

export function rateLimit(req: Request, res: Response, scope: string, limit = 10, windowMs = 10 * 60_000): boolean {
  const key = rateKey(req, scope);
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  entry.count += 1;
  if (entry.count > limit) {
    res.status(429).json({ error: 'Too many attempts. Try again later.' });
    return false;
  }
  return true;
}

/* ---------------------------------------------------------------- handlers */

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;

export function handleRegister(req: Request, res: Response): void {
  if (!env.allowRegister) {
    res.status(403).json({ error: 'Registration is disabled' });
    return;
  }
  if (!rateLimit(req, res, 'register', 6, 30 * 60_000)) return;

  const body = req.body as { username?: string; password?: string };
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');

  if (!USERNAME_RE.test(username)) {
    res.status(400).json({ error: 'Username must be 3–32 chars (letters, numbers, . _ -)' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters' });
    return;
  }
  if (findUserByUsername(username)) {
    res.status(409).json({ error: 'Username already taken' });
    return;
  }

  const firstUser = countUsers() === 0;
  const user = createUser(username, hashPassword(password));
  setSessionCookie(res, user.id, user.username);
  res.status(201).json({
    user: { id: user.id, username: user.username, createdAt: user.createdAt },
    firstUser,
  });
}

export function handleLogin(req: Request, res: Response): void {
  if (!rateLimit(req, res, 'login', 12, 10 * 60_000)) return;

  const body = req.body as { username?: string; password?: string };
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');

  const user = findUserByUsername(username);
  if (!user || !verifyPassword(password, user.password)) {
    // Constant-ish time to avoid trivial user enumeration timing.
    crypto.createHash('sha256').update(password).digest();
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  setSessionCookie(res, user.id, user.username);
  res.json({ user: { id: user.id, username: user.username, createdAt: user.createdAt } });
}

export function handleLogout(_req: Request, res: Response): void {
  clearSessionCookie(res);
  res.json({ ok: true });
}

export function handleMe(req: Request, res: Response): void {
  const user = req.user!;
  res.json({ user: { id: user.id, username: user.username, createdAt: user.createdAt } });
}

export function handleChangePassword(req: Request, res: Response): void {
  if (!rateLimit(req, res, 'password', 8, 15 * 60_000)) return;
  const user = req.user!;
  const body = req.body as { currentPassword?: string; newPassword?: string };

  if (!verifyPassword(String(body.currentPassword ?? ''), user.password)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  const newPassword = String(body.newPassword ?? '');
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters' });
    return;
  }

  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
  setSessionCookie(res, user.id, user.username);
  res.json({ ok: true });
}
