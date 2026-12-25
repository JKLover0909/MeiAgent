import { randomUUID } from 'node:crypto';
import { startGateway } from '../../deploy/model-gateway/server.mjs';
import { gateway } from './http.mjs';

export async function managed(t) {
  const mailbox = [];
  const key = randomUUID();
  const upstream = await gateway(t, ({ req, res, body }) => {
    if (req.headers.authorization !== 'Bearer ' + key || req.url !== '/v1/chat/completions') {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const read = body.messages.some((m) => m.role === 'tool');
    const delta = read
      ? { content: 'The sample contains 25 boxes.' }
      : {
          tool_calls: [
            {
              index: 0,
              id: 'read',
              function: { name: 'read_file', arguments: JSON.stringify({ path: 'sample.txt' }) },
            },
          ],
        };
    res.write(
      'data: ' +
        JSON.stringify({ choices: [{ delta, finish_reason: read ? 'stop' : 'tool_calls' }] }) +
        '\n\n',
    );
    res.end('data: [DONE]\n\n');
  });
  const email = 'operator@example.org';
  const service = await startGateway({
    upstream: upstream.base + '/v1',
    modelIds: ['sample-agent'],
    apiKey: key,
    emails: [email],
    database: ':memory:',
    sendCode: async (to, code) => {
      mailbox.push({ to, code });
    },
  });
  t.after(() => service.close());
  return { env: { MEIAGENT_AUTH_URL: service.origin }, mailbox, email, seen: upstream.seen };
}
