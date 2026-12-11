import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WEB_DIST, env } from '../env.js';
import { countUsers } from '../db.js';
import { requireAuth, handleLogin, handleLogout, handleMe, handleRegister, handleChangePassword } from './auth.js';
import { makeAccountHandlers } from './accounts.js';
import type { RunnerManager } from '../engine/runner.js';
import type { Hub } from '../realtime/hub.js';

type AsyncHandler = (req: Request, res: Response) => Promise<void>;
const asyncRoute = (fn: AsyncHandler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

export function createApp(runner: RunnerManager, hub: Hub) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && env.webOrigin && origin === env.webOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!origin || origin !== env.webOrigin) {
        res.sendStatus(403);
        return;
      }
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: '1.0.0',
      uptime: Math.round(process.uptime()),
      clients: hub.clientCount(),
      users: countUsers(),
      registrationOpen: env.allowRegister,
    });
  });

  app.post('/api/auth/register', handleRegister);
  app.post('/api/auth/login', handleLogin);
  app.post('/api/auth/logout', handleLogout);
  app.get('/api/auth/me', requireAuth, handleMe);
  app.post('/api/auth/password', requireAuth, handleChangePassword);

  const handlers = makeAccountHandlers(runner, hub);
  const api = express.Router();
  api.use(requireAuth);

  api.get('/accounts', handlers.list);
  api.post('/accounts', asyncRoute(handlers.create));
  api.patch('/accounts/:id', asyncRoute(handlers.update));
  api.delete('/accounts/:id', asyncRoute(handlers.remove));
  api.post('/accounts/:id/verify', asyncRoute(handlers.verify));
  api.get('/accounts/:id/config', handlers.getConfig);
  api.put('/accounts/:id/config', handlers.saveConfig);
  api.get('/accounts/:id/stats', handlers.stats);
  api.get('/accounts/:id/logs', handlers.logs);
  api.post('/accounts/:id/control', asyncRoute(handlers.control));
  api.post('/accounts/:id/command', handlers.command);
  api.post('/accounts/:id/captcha', asyncRoute(handlers.captcha));

  app.use('/api', api);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
    app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(WEB_DIST, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('text/plain').send(
        'Midzett Tools API is running.\n\nWeb bundle not built yet — run `npm run dev` for the Vite dev server (http://localhost:5173) or `npm run build` for production.',
      );
    });
  }

  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api]', error);
    if (res.headersSent) return;
    const status = typeof error?.status === 'number' ? error.status : 500;
    res.status(status).json({ error: status === 500 ? 'Internal server error' : String(error.message) });
  });

  return app;
}
