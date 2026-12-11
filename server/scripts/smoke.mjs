/* End-to-end smoke test: auth → account → websocket → runner failure path → cleanup.
   Run while the server is up: node server/scripts/smoke.mjs [http://localhost:8787] */

import WebSocket from 'ws';

const BASE = process.argv[2] ?? 'http://localhost:8787';
const USER = process.env.SMOKE_USER ?? 'operator';
const PASS = process.env.SMOKE_PASS ?? 'midzett123';

let cookie = '';

async function call(path, init = {}) {
  const response = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...(init.headers ?? {}),
    },
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  for (const entry of cookies) {
    const pair = entry.split(';')[0];
    if (pair.startsWith('mz_session=')) cookie = pair;
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

let login = await call('/auth/login', {
  method: 'POST',
  body: JSON.stringify({ username: USER, password: PASS }),
});
if (login.status !== 200) {
  login = await call('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: USER, password: PASS }),
  });
}
check('auth session', login.status < 300, `HTTP ${login.status}`);

const me = await call('/auth/me');
check('session cookie works', me.status === 200 && me.body?.user?.username === USER);

const created = await call('/accounts', {
  method: 'POST',
  body: JSON.stringify({
    name: `Smoke ${Date.now().toString(36)}`,
    token: 'SMOKE_TOKEN_000000000000000000000000',
    channelId: '123456789012345678',
    skipVerify: true,
    start: false,
  }),
});
check('create account', created.status === 201, `HTTP ${created.status} ${created.body?.error ?? ''}`);
const accountId = created.body?.account?.id;
if (!accountId) {
  console.log(JSON.stringify(results, null, 2));
  process.exit(1);
}

const events = [];
const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws`, { headers: { cookie } });
const hello = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('ws hello timeout')), 5000);
  ws.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    events.push(message);
    if (message.type === 'hello') {
      clearTimeout(timer);
      resolve(message);
    }
  });
  ws.on('error', reject);
});
check('websocket hello', Array.isArray(hello.accounts), `${hello.accounts?.length ?? 0} account(s)`);

ws.send(JSON.stringify({ type: 'ping' }));

const start = await call(`/accounts/${accountId}/control`, {
  method: 'POST',
  body: JSON.stringify({ action: 'start' }),
});
check('start runner', start.status === 200, `HTTP ${start.status} status=${start.body?.account?.status}`);

await new Promise((resolve) => setTimeout(resolve, 9000));

const list = await call('/accounts');
const account = list.body?.accounts?.find((item) => item.id === accountId);
check(
  'runner reports failure for invalid token',
  account && ['error', 'connecting'].includes(account.status),
  `status=${account?.status} detail=${account?.statusDetail ?? ''}`,
);
check(
  'status events streamed',
  events.some((event) => event.type === 'status' && event.accountId === accountId),
  `${events.filter((event) => event.type === 'status').length} event(s)`,
);

const logs = await call(`/accounts/${accountId}/logs`);
const lines = logs.body?.logs ?? [];
check('logs persisted', lines.length > 0, `${lines.length} line(s)`);
if (lines.length) {
  for (const line of lines.slice(-5)) {
    console.log(`      [${line.level}] ${line.module}: ${line.message}`);
  }
}
check(
  'ws log stream',
  events.some((event) => event.type === 'log' && event.accountId === accountId),
  `${events.filter((event) => event.type === 'log').length} line(s)`,
);

const configRead = await call(`/accounts/${accountId}/config`);
check('config roundtrip', configRead.status === 200 && configRead.body?.config?.grinding?.hunt?.enabled === true);

const configWrite = await call(`/accounts/${accountId}/config`, {
  method: 'PUT',
  body: JSON.stringify({ config: configRead.body.config }),
});
check('config save', configWrite.status === 200);

const stats = await call(`/accounts/${accountId}/stats?range=24h`);
check('stats endpoint', stats.status === 200 && Array.isArray(stats.body?.series));

const removed = await call(`/accounts/${accountId}`, { method: 'DELETE' });
check('delete account', removed.status === 200);

ws.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
