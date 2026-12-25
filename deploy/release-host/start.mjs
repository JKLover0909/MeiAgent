import { startReleaseHost } from './server.mjs';
const directory = process.argv[2];
const publicKey = process.env.MEIAGENT_UPDATE_PUBLIC_KEY;
if (!directory || !publicKey)
  throw Error('Provide a signed release directory and MEIAGENT_UPDATE_PUBLIC_KEY');
process.umask(0o077);
const host = await startReleaseHost({
  directory,
  publicKey,
  port: Number(process.env.MEIAGENT_RELEASE_PORT || 0),
  feedbackFile: process.env.MEIAGENT_FEEDBACK_DB,
});
console.log('MeiAgent downloads', host.origin);
let closing;
const close = () => {
  closing ??= host.close();
};
process.once('SIGTERM', close);
process.once('SIGINT', close);
