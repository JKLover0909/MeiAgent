import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

export function testServer() {
  const server = new McpServer({ name: 'sample', version: '1.0.0' });
  server.registerTool(
    'area',
    {
      description: 'Area of a rectangle',
      inputSchema: { width: z.number().positive(), height: z.number().positive() },
    },
    async ({ width, height }) => ({ content: [{ type: 'text', text: String(width * height) }] }),
  );
  return server;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await testServer().connect(new StdioServerTransport());
