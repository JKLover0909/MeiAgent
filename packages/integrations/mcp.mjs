import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { endpoint } from '../protocol/http.mjs';
import { AppError, requireThat } from '../protocol/errors.mjs';
import { basicEnv } from './process.mjs';

const serverSpec = z
  .object({
    name: z.string().trim().min(1).max(70),
    kind: z.enum(['stdio', 'http']),
    target: z.string().trim().min(1).max(512),
    args: z.array(z.string().max(1500)).max(32).default([]),
  })
  .strict();

export function registerServer(store, workspace, input) {
  const parsed = serverSpec.parse(input);
  if (parsed.kind === 'http') parsed.target = endpoint(parsed.target);
  else requireThat(isAbsolute(parsed.target), 'Select an absolute program path');
  const servers = store.get('mcp:' + workspace, []);
  requireThat(
    servers.length < 20 && !servers.some((item) => item.name === parsed.name),
    'Choose a unique server name',
  );
  return store.set('mcp:' + workspace, [...servers, { ...parsed, id: randomUUID() }]);
}

async function withServer(server, space, signal, fn) {
  const client = new Client({ name: 'MeiAgent', version: '0.1.0' });
  const transport =
    server.kind === 'stdio'
      ? new StdioClientTransport({
          command: server.target,
          args: server.args,
          env: basicEnv(),
          cwd: space.checkRoot(),
          stderr: 'ignore',
        })
      : new StreamableHTTPClientTransport(new URL(endpoint(server.target)), {
          requestInit: { redirect: 'error' },
        });
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  try {
    timeout.throwIfAborted();
    await client.connect(transport, { signal: timeout, timeout: 12000 });
    return await fn(client, timeout);
  } catch (error) {
    timeout.throwIfAborted();
    if (error instanceof AppError) throw error;
    throw new AppError('MCP server unavailable or returned an invalid response', 502, 'mcp');
  } finally {
    await client.close().catch(() => {});
  }
}

async function list(client, signal) {
  const tools = [];
  let cursor;
  for (let i = 0; i < 5; i++) {
    const page = await client.listTools({ cursor }, { signal });
    for (const { name, description, inputSchema } of page.tools) {
      if (!/^[\w.-]{1,128}$/.test(name)) continue;
      tools.push({ name, description: description?.slice(0, 800) || '', inputSchema });
    }
    cursor = page.nextCursor;
    if (!cursor || tools.length >= 100) break;
  }
  return tools.slice(0, 100);
}
export function discover(server, space, signal) {
  return withServer(server, space, signal, list);
}

export async function useServer(ctx, { serverId, tool, parameters = {} }) {
  const server = ctx.servers.find((item) => item.id === serverId);
  requireThat(server && ctx.settings.mcp, 'MCP connection disabled', 403);
  const detail = JSON.stringify(
    { server: server.name, target: server.target, args: server.args, tool, parameters },
    null,
    2,
  );
  requireThat(detail.length <= 15000, 'MCP input is too long for review');
  await ctx.approvals.decide(ctx, { kind: tool ? 'mcp' : 'connect', detail });
  return withServer(server, ctx.space, ctx.signal, async (client, signal) => {
    const tools = await list(client, signal);
    if (!tool) return { tools };
    requireThat(
      tools.some((entry) => entry.name === tool),
      'Unknown MCP tool',
    );
    const result = await client.callTool({ name: tool, arguments: parameters }, undefined, { signal });
    const content = (result.content || [])
      .filter((item) => item.type === 'text')
      .map((item) => item.text)
      .join('\n')
      .slice(0, 24000);
    return { isError: Boolean(result.isError), content };
  });
}
