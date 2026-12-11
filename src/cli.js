#!/usr/bin/env node
// Entry point. With no arguments it is the MCP server (stdio), which is how MCP
// clients launch it; subcommands are for people.
const [cmd] = process.argv.slice(2);

const usage = `dubler-mcp             run the MCP server (stdio)
dubler-mcp doctor      check every link in the chain, with fixes
dubler-mcp status      print dubler_status as JSON
dubler-mcp --version   print the version`;

if (!cmd) {
  await import('./server.js');
} else if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
  const { version } = await import('./version.js');
  console.log(version);
} else if (cmd === 'doctor') {
  const { doctor } = await import('./doctor.js');
  process.exit(await doctor());
} else if (cmd === 'status') {
  const { status } = await import('./tools.js');
  console.log(JSON.stringify(status(), null, 1));
} else {
  console.log(usage);
  process.exit(cmd === 'help' || cmd === '--help' || cmd === '-h' ? 0 : 1);
}
