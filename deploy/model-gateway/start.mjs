import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { startGateway } from './server.mjs';
import { mailDelivery } from './mail.mjs';

process.umask(0o077);
const env = process.env;
const database = env.MEIAGENT_GATEWAY_DB;
const allowlist = env.MEIAGENT_ACCOUNTS_FILE;
if (!database || !isAbsolute(database) || !allowlist || !isAbsolute(allowlist))
  throw Error('Set absolute paths for MEIAGENT_GATEWAY_DB and MEIAGENT_ACCOUNTS_FILE');
function list(value, delimiter) {
  return value
    .split(delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
}
const emails = list(readFileSync(allowlist, 'utf8'), /\r?\n/);
const modelIds = list(env.MEIAGENT_MODELS || '', ',');
mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
const host = await startGateway({
  database,
  emails,
  modelIds,
  port: Number(env.MEIAGENT_GATEWAY_PORT || 0),
  upstream: env.MEIAGENT_UPSTREAM_URL,
  apiKey: env.MEIAGENT_UPSTREAM_KEY,
  sendCode: mailDelivery(env.MEIAGENT_MAIL_FROM, env.MEIAGENT_SENDMAIL),
});
console.log('MeiAgent gateway', host.origin);
process.once('SIGTERM', () => host.close());
process.once('SIGINT', () => host.close());
