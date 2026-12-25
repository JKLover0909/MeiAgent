import { once } from 'node:events';
import { reports } from '../deploy/release-host/feedback.mjs';

const path = process.env.MEIAGENT_FEEDBACK_DB;
if (!path) throw Error('Set MEIAGENT_FEEDBACK_DB to the inbox path');
for (const row of reports(path)) {
  if (!process.stdout.write(JSON.stringify(row) + '\n')) await once(process.stdout, 'drain');
}
