import http from 'node:http';
import { listAccounts, pruneAll } from './db.js';
import { env, DATA_DIR } from './env.js';
import { RunnerManager } from './engine/runner.js';
import { Hub } from './realtime/hub.js';
import { serializeAccount } from './http/accounts.js';
import { createApp } from './http/app.js';

let runner: RunnerManager;

const hub = new Hub((userId) =>
  listAccounts(userId).map((account) => serializeAccount(account, runner)),
);

runner = new RunnerManager(hub);

const app = createApp(runner, hub);
const server = http.createServer(app);
hub.attach(server);

server.listen(env.port, env.host, () => {
  const shown = env.host === '0.0.0.0' ? 'localhost' : env.host;
  console.log('');
  console.log('  ███  MIDZETT TOOLS');
  console.log(`  api      http://${shown}:${env.port}`);
  console.log(`  data     ${DATA_DIR}`);
  console.log(`  mode     ${env.servingMode}`);
  console.log('');
  runner.boot();
  pruneAll();
  setInterval(pruneAll, 6 * 60 * 60_000).unref();
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[midzett] ${signal} received — shutting down`);
  try {
    runner.shutdown();
  } catch (error) {
    console.error(error);
  }
  hub.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[midzett] unhandled rejection:', reason);
});
