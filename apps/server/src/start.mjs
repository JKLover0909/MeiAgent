import { startServer } from './server.mjs';

const server = await startServer({ port: Number(process.env.MEIAGENT_PORT || 0) });
console.log('MeiAgent\n' + server.launchUrl);
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await server.close();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
