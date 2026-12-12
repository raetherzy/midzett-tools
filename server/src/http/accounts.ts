import type { Request, Response } from 'express';
import {
  createAccount,
  deleteAccount,
  findAccountForUser,
  listAccounts,
  listLogs,
  listSnapshots,
  saveAccountConfig,
  updateAccountFields,
  type AccountRecord,
} from '../db.js';
import { decryptSecret, encryptSecret } from '../crypto.js';
import { normalizeConfig, type AccountConfig } from '../types.js';
import type { RunnerManager } from '../engine/runner.js';
import type { Hub } from '../realtime/hub.js';

export interface DiscordUser {
  id: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
}

const CHANNEL_RE = /^\d{15,25}$/;

export function serializeAccount(account: AccountRecord, runner: RunnerManager) {
  const snap = runner.snapshotFor(account.id);
  return {
    id: account.id,
    name: account.name,
    channelId: account.channelId,
    guildId: account.guildId,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    status: snap?.status ?? account.status,
    statusDetail: snap?.statusDetail ?? '',
    stats: snap?.stats ?? account.stats,
    captcha: snap?.captcha ?? null,
    queueSize: snap?.queueSize ?? 0,
    currentCommand: snap?.currentCommand ?? null,
    commandQueue: snap?.commandQueue ?? [],
    upcomingCommands: snap?.upcomingCommands ?? [],
    uptimeMs: snap?.uptimeMs ?? 0,
    gamblingHalted: snap?.gamblingHalted ?? false,
    throttleUntil: snap?.throttleUntil ?? 0,
    running: Boolean(snap && snap.status !== 'stopped' && snap.status !== 'error'),
    config: {
      autoStart: account.config.general.autoStart,
      hunt: account.config.grinding.hunt.enabled,
      battle: account.config.grinding.battle.enabled,
      gambling: account.config.gambling.enabled,
    },
  };
}

export async function verifyDiscordToken(
  token: string,
): Promise<{ ok: true; user: DiscordUser; token: string } | { ok: false; error: string }> {
  const input = token.trim();
  const explicitBotToken = input.match(/^Bot\s+(.+)$/i)?.[1];
  const rawToken = explicitBotToken ?? input;
  const candidates = explicitBotToken
    ? [{ authorization: `Bot ${rawToken}`, storedToken: `Bot ${rawToken}` }]
    : [
        { authorization: rawToken, storedToken: rawToken },
        { authorization: `Bot ${rawToken}`, storedToken: `Bot ${rawToken}` },
      ];

  try {
    for (const candidate of candidates) {
      const response = await fetch('https://discord.com/api/v9/users/@me', {
        headers: { Authorization: candidate.authorization, 'User-Agent': 'Mozilla/5.0 (Midzett Tools)' },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401 || response.status === 403) continue;
      if (!response.ok) return { ok: false, error: `Discord responded with HTTP ${response.status}` };
      const data = (await response.json()) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
      };
      if (!data.id || !data.username) return { ok: false, error: 'Unexpected response from Discord' };
      return {
        ok: true,
        token: candidate.storedToken,
        user: {
          id: String(data.id),
          username: data.username,
          globalName: data.global_name ?? null,
          avatar: data.avatar ?? null,
        },
      };
    }
    return { ok: false, error: 'Discord rejected this token (invalid or expired)' };
  } catch (error: any) {
    return { ok: false, error: `Cannot reach Discord: ${error?.message ?? error}` };
  }
}

export function makeAccountHandlers(runner: RunnerManager, hub: Hub) {
  const accountFor = (req: Request): AccountRecord | null => {
    const account = findAccountForUser(String(req.params.id), req.user!.id);
    return account;
  };

  return {
    list(req: Request, res: Response): void {
      const accounts = listAccounts(req.user!.id);
      res.json({ accounts: accounts.map((account) => serializeAccount(account, runner)) });
    },

    async create(req: Request, res: Response): Promise<void> {
      const body = req.body as {
        name?: string;
        token?: string;
        channelId?: string;
        guildId?: string;
        skipVerify?: boolean;
        start?: boolean;
      };

      const name = String(body.name ?? '').trim().slice(0, 40);
      const token = String(body.token ?? '').trim().replace(/^["'`]|["'`]$/g, '');
      const channelId = String(body.channelId ?? '').trim();
      const guildId = String(body.guildId ?? '').trim();

      if (name.length < 2) {
        res.status(400).json({ error: 'Give this account a name (min 2 characters)' });
        return;
      }
      if (token.length < 20) {
        res.status(400).json({ error: 'Discord token looks too short' });
        return;
      }
      if (!CHANNEL_RE.test(channelId)) {
        res.status(400).json({ error: 'Channel ID must be a numeric Discord channel id' });
        return;
      }
      if (guildId && !CHANNEL_RE.test(guildId)) {
        res.status(400).json({ error: 'Guild ID must be numeric' });
        return;
      }

      let tokenToStore = token;
      if (!body.skipVerify) {
        const verified = await verifyDiscordToken(token);
        if (!verified.ok) {
          res.status(400).json({ error: verified.error });
          return;
        }
        tokenToStore = verified.token;
      }

      const existing = listAccounts(req.user!.id);
      if (existing.some((account) => account.name.toLowerCase() === name.toLowerCase())) {
        res.status(409).json({ error: 'An account with this name already exists' });
        return;
      }

      const account = createAccount({
        userId: req.user!.id,
        name,
        token: encryptSecret(tokenToStore),
        channelId,
        guildId,
        status: 'stopped',
      });

      hub.broadcastAccountsChanged(req.user!.id);
      const shouldStart = body.start !== false && account.config.general.autoStart;
      if (shouldStart) {
        void runner.start(account);
      }
      res.status(201).json({ account: serializeAccount(account, runner) });
    },

    async update(req: Request, res: Response): Promise<void> {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const body = req.body as { name?: string; channelId?: string; guildId?: string; token?: string };
      const fields: { name?: string; channelId?: string; guildId?: string; token?: string } = {};

      if (body.name !== undefined) {
        const name = String(body.name).trim().slice(0, 40);
        if (name.length < 2) {
          res.status(400).json({ error: 'Name is too short' });
          return;
        }
        fields.name = name;
      }
      if (body.channelId !== undefined) {
        const channelId = String(body.channelId).trim();
        if (!CHANNEL_RE.test(channelId)) {
          res.status(400).json({ error: 'Invalid channel id' });
          return;
        }
        fields.channelId = channelId;
      }
      if (body.guildId !== undefined) {
        const guildId = String(body.guildId).trim();
        if (guildId && !CHANNEL_RE.test(guildId)) {
          res.status(400).json({ error: 'Invalid guild id' });
          return;
        }
        fields.guildId = guildId;
      }
      if (body.token !== undefined) {
        const token = String(body.token).trim().replace(/^["'`]|["'`]$/g, '');
        if (token.length < 20) {
          res.status(400).json({ error: 'Token looks too short' });
          return;
        }
        fields.token = encryptSecret(token);
      }

      const previousStatus = runner.snapshotFor(account.id)?.status;
      updateAccountFields(account.id, fields);
      const refreshed = accountFor(req)!;
      if (fields.token && ['online', 'connecting', 'paused', 'captcha'].includes(previousStatus ?? '')) {
        await runner.restart(refreshed);
      } else {
        runner.updateMeta(account.id, { name: fields.name, channelId: fields.channelId });
      }
      hub.broadcastAccountsChanged(req.user!.id);
      res.json({ account: serializeAccount(refreshed, runner) });
    },

    async remove(req: Request, res: Response): Promise<void> {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      await runner.remove(account.id);
      deleteAccount(account.id);
      hub.broadcastAccountsChanged(req.user!.id);
      res.json({ ok: true });
    },

    async verify(req: Request, res: Response): Promise<void> {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const suppliedToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      let token = suppliedToken;
      if (!token) {
        try {
          token = decryptSecret(account.token);
        } catch {
          res.status(400).json({ error: 'Stored token cannot be decrypted — re-save it' });
          return;
        }
      }
      const result = await verifyDiscordToken(token);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      if (!suppliedToken && result.token !== token) {
        updateAccountFields(account.id, { token: encryptSecret(result.token) });
      }
      res.json({ ok: true, user: result.user });
    },

    getConfig(req: Request, res: Response): void {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json({ config: account.config });
    },

    saveConfig(req: Request, res: Response): void {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const config: AccountConfig = normalizeConfig((req.body as { config?: unknown }).config ?? req.body);
      saveAccountConfig(account.id, config);
      runner.applyConfig(account.id, config);
      res.json({ config });
    },

    stats(req: Request, res: Response): void {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const range = String(req.query.range ?? '24h');
      const ranges: Record<string, number> = {
        '1h': 3_600_000,
        '6h': 6 * 3_600_000,
        '24h': 24 * 3_600_000,
        '7d': 7 * 86_400_000,
        '30d': 30 * 86_400_000,
      };
      const windowMs = ranges[range] ?? ranges['24h'];
      const series = listSnapshots(account.id, Date.now() - windowMs);
      res.json({ series, range });
    },

    logs(req: Request, res: Response): void {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const limit = Number(req.query.limit ?? 250);
      const level = String(req.query.level ?? '');
      let entries = listLogs(account.id, Number.isFinite(limit) ? limit : 250);
      if (level && level !== 'all') entries = entries.filter((entry) => entry.level === level);
      res.json({ logs: entries });
    },

    async control(req: Request, res: Response): Promise<void> {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const action = String((req.body as { action?: string }).action ?? '');

      switch (action) {
        case 'start':
          await runner.start(account);
          break;
        case 'stop':
          await runner.stop(account.id);
          break;
        case 'restart':
          await runner.restart(account);
          break;
        case 'pause':
          runner.pause(account.id, true);
          break;
        case 'resume':
          runner.pause(account.id, false);
          break;
        case 'reset-gambling':
          runner.resetGambling(account.id);
          break;
        default:
          res.status(400).json({ error: `Unknown action: ${action}` });
          return;
      }

      res.json({ ok: true, account: serializeAccount(accountFor(req)!, runner) });
    },

    command(req: Request, res: Response): void {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const content = String((req.body as { content?: string }).content ?? '').trim();
      if (!content || content.length > 200) {
        res.status(400).json({ error: 'Command must be 1–200 characters' });
        return;
      }
      const sent = runner.sendManual(account.id, content);
      if (!sent) {
        res.status(409).json({ error: 'Account is not running' });
        return;
      }
      res.json({ ok: true });
    },

    async captcha(req: Request, res: Response): Promise<void> {
      const account = accountFor(req);
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const answer = (req.body as { answer?: string }).answer;
      const solved = await runner.resolveCaptcha(account.id, answer);
      if (!solved) {
        res.status(409).json({ error: 'No captcha pending for this account' });
        return;
      }
      res.json({ ok: true });
    },
  };
}
