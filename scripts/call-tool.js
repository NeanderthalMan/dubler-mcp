#!/usr/bin/env node
// Call one tool on the server over stdio, the way an MCP client would.
//   node scripts/call-tool.js            list tools
//   node scripts/call-tool.js <tool> '<json args>'
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

const [name, args = '{}'] = process.argv.slice(2);
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../src/cli.js', import.meta.url))],
  env: process.env,
});
const client = new Client({ name: 'call-tool', version: '0' });
await client.connect(transport);
if (!name) {
  const { tools } = await client.listTools();
  for (const t of tools) console.log(`${t.name}: ${t.description.slice(0, 90)}`);
} else {
  const r = await client.callTool({ name, arguments: JSON.parse(args) });
  console.log(r.isError ? 'ERROR: ' : '', r.content.map((c) => c.text).join('\n'));
}
await client.close();
