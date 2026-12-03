#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import chalk from 'chalk';

const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf-8'));

const program = new Command();
program
  .name('campus')
  .description('Campus local gratuito: consulta tu universidad desde tu equipo. Campus Plus ofrece conexión hospedada.')
  .version(version)
  .addHelpText('beforeAll', '\n  campus-cli · local gratuito + Campus Plus hospedado\n');

// Import providers only for the selected mode. Hosted access keeps its own
// authentication and plan checks; a relay error never selects local execution.
async function main() {
  const hosted = program.command('hosted').description('Campus Plus: conexión hospedada, con el plan y cupo de tu cuenta');
  // Commander resolves this subcommand before any of its nested arguments.
  if (process.argv[2] === 'hosted') {
    const { relayCommands } = await import('./relay/commands.js');
    relayCommands(hosted);
    hosted.command('mcp').description('Conecta tu cliente MCP al servicio hospedado de Campus Plus por stdio')
      .action(async () => {
        const { startMcpServer } = await import('./mcp/server.js');
        await startMcpServer();
      });
  } else {
    const { localCommands } = await import('./local-commands.js');
    localCommands(program);
    program.command('mcp').description('Inicia el servidor MCP local gratuito (stdio)')
      .action(async () => {
        const { startLocalMcpServer } = await import('./mcp/local.js');
        await startLocalMcpServer();
      });
  }

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  console.error(chalk.red(err.message));
  process.exit(1);
});
