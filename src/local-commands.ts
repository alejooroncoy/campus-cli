import type { Command } from 'commander';
import chalk from 'chalk';
import { coursesCommand, messagesCommand } from './providers/blackboard/commands/courses.js';
import { apiDocsCommand } from './providers/blackboard/commands/api-docs.js';
import { downloadCommand } from './providers/blackboard/commands/download.js';
import { assignmentsCommand } from './providers/blackboard/commands/assignments.js';
import { miupcCommands } from './providers/miupc/commands.js';
import { upnCommands } from './providers/upn/commands.js';
import { moodleCommands } from './providers/moodle/commands.js';
import { readMoodle } from './providers/moodle/index.js';
import { requireLocalMoodle, usesMoodle, connectCampus, disconnectCampus, localCampusAccount, requireLocalCampusConnection } from './local-connection.js';
import { loadOrRefreshSession, saveSession, isSessionValid } from './providers/blackboard/auth/session.js';
import { assertPublicApiUrl, createClient } from './providers/blackboard/api/client.js';
import { getMe, getSystemVersion } from './providers/blackboard/api/courses.js';
import { resolveDisplayName, getSsoExpiry } from './providers/blackboard/auth/login.js';
import { ok, fail, hint, formatSessionLifetime } from './ui/theme.js';
import type { AxiosInstance, Method } from 'axios';

/**
 * La forma de la ruta no depende de la universidad: se rechaza antes de cargar (o renovar) la sesión.
 * El origen se comprueba después, en rawApiRequest, con el de la sesión.
 */
export function assertPublicApiPath(apiPath: string): void {
  let pathname: string;
  try {
    pathname = new URL(apiPath, 'https://blackboard.invalid').pathname;
  } catch {
    throw new Error(`Invalid URL: ${apiPath}`);
  }
  if (!pathname.startsWith('/learn/api/public/')) throw new Error('Raw API calls are restricted to /learn/api/public/ endpoints');
}

/**
 * `campus api`: la ruta se valida contra el origen del cliente, que sale de la sesión.
 * Así una ruta absoluta de UPN, Ulima o una universidad del catálogo pasa si es de su propio Blackboard.
 */
export function rawApiRequest(
  client: AxiosInstance, method: string, apiPath: string, opts: { params?: Record<string, string>; data?: unknown } = {},
) {
  const origin = client.defaults.baseURL;
  // Sin origen no se adivina UPC: el cliente siempre debe venir de createClient.
  if (!origin) throw new Error('Blackboard client without its university origin');
  assertPublicApiUrl(apiPath, origin);
  return client.request({ method: method.toLowerCase() as Method, url: apiPath, params: opts.params, data: opts.data });
}


/** Free local queries share Campus identity and the verified vault connection. */
export function localCommands(program: Command): void {
  const moodle = usesMoodle();
  program.hook('preAction', async (_root, command) => {
    if (command.parent?.name() === 'account' || ['login', 'logout', 'mcp', 'endpoints'].includes(command.name())) return;
    if (command.parent?.name() === 'tools') return; // Calls authorize at the MCP tool boundary.
    if (!moodle) await requireLocalCampusConnection();
  });
  const configureLogin = (command: Command) => command
    .option('--university <id>', 'Universidad anunciada por Campus')
    .option('--university-url <url>', 'Agregar o buscar tu aula virtual por su URL pública de acceso')
    .option('--country <iso>', 'País de la universidad para --university-url (dos letras, por ejemplo BO)')
    .option('--consent-session-upload', 'Autorizar el envío de la sesión universitaria al vault de Campus')
    .option('--save-credentials', 'Universidades sin SSO: guardar usuario y contraseña en el llavero de esta PC para volver a iniciar sesión solo')
    .option('--no-save-credentials', 'No guardar usuario ni contraseña, y borrar lo guardado para esta universidad')
    .action(connectCampus);
  configureLogin(program.command('login').description('Iniciar sesión en Campus y conectar la universidad al vault para uso local y hospedado'));
  program.command('logout').description('Cerrar la conexión Campus de este equipo').action(disconnectCampus);
  const account = program.command('account').description('Cuenta Campus compartida por el modo local gratuito y Campus Plus');
  configureLogin(account.command('login').description('Alias de campus login'));
  account.command('logout').description('Cerrar la conexión de este equipo').action(disconnectCampus);
  account.command('whoami').description('Mostrar la cuenta Campus autenticada')
    .action(async () => console.log(JSON.stringify(await localCampusAccount(), null, 2)));
  const tools = program.command('tools').description('Herramientas del servidor MCP local gratuito');
  const withTools = async (run: (client: import('@modelcontextprotocol/sdk/client/index.js').Client) => Promise<unknown>) => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { createLocalMcpServer } = await import('./mcp/local.js');
    const server = createLocalMcpServer();
    const client = new Client({ name: 'campus-local-cli', version: '1' });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(remote);
      await client.connect(local);
      console.log(JSON.stringify(await run(client), null, 2));
    } finally {
      await client.close();
      await server.close();
    }
  };
  tools.command('list').description('Listar herramientas locales').action(() => withTools(client => client.listTools()));
  tools.command('call <name>').description('Ejecutar una herramienta local; las escrituras que exigen confirmación requieren un cliente MCP con elicitación')
    .option('--args <json>', 'Argumentos como objeto JSON', '{}')
    .action((name, opts) => withTools(async client => {
      const args: unknown = JSON.parse(opts.args);
      if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('Los argumentos deben ser un objeto JSON.');
      const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
      if (result.isError) process.exitCode = 1;
      return result;
    }));
  if (moodle) {
    moodleCommands(program, async (tool, args) => {
      console.log(JSON.stringify(await readMoodle(await requireLocalMoodle(), tool, args), null, 2));
    });
    return;
  }
  program.command('whoami').description('Mostrar el perfil universitario desde el equipo')
    .action(async () => {
      const loaded = await loadOrRefreshSession();
      if (!isSessionValid(loaded)) throw new Error('Renueva tu sesión con campus login.');
      console.log(JSON.stringify(await getMe(createClient(loaded!)), null, 2));
    });
  // Course commands
  coursesCommand(program);
  messagesCommand(program);

  // Status / ping
  program
    .command('status')
    .description('Estado de sesión y versión del servidor')
    .option('--json', 'Output raw JSON')
    .action(async (opts) => {
      let session = await loadOrRefreshSession();
      const valid = isSessionValid(session);

      const client = createClient(session ?? { cookies: [], xsrfToken: '', expiresAt: 0 });
      const sysVersion = valid ? await getSystemVersion(client).catch(() => null) : null;

      // Self-heal old sessions with userName=null.
      if (valid && !session!.userName) {
        try {
          const me = await getMe(client);
          const name = resolveDisplayName(me);
          if (name) {
            session = { ...session!, userId: session!.userId ?? me?.id, userName: name };
            saveSession(session!);
          }
        } catch {}
      }

      const ssoExpiresAt = valid ? (session!.ssoExpiresAt ?? getSsoExpiry(session!.cookies)) : undefined;

      const result = {
        loggedIn: valid,
        user: valid ? { id: session!.userId, name: session!.userName } : null,
        sessionExpiresAt: valid ? new Date(session!.expiresAt).toISOString() : null,
        ssoExpiresAt: ssoExpiresAt ? new Date(ssoExpiresAt).toISOString() : null,
        server: sysVersion?.learn ?? null,
      };

      if (opts.json) { console.log(JSON.stringify(result, null, 2)); return; }

      const v = sysVersion?.learn;
      console.log(`\n  Servidor: ${chalk.cyan(`Blackboard Learn ${v?.major}.${v?.minor}.${v?.patch} (${v?.build})`)}`);
      if (valid) {
        const { summary, note } = formatSessionLifetime(session!.expiresAt, ssoExpiresAt);
        console.log(`  Sesión:   ${ok(`autenticado como ${chalk.bold(session!.userName || session!.userId || 'unknown')}`)}`);
        console.log(`            ${chalk.gray(summary)}`);
        console.log(`            ${chalk.gray(note)}`);
      } else {
        console.log(`  Sesión:   ${fail('no autenticado')} — ejecuta: ${hint('campus login')}`);
      }
      console.log('');
    });

  // Endpoint docs
  apiDocsCommand(program);

  // Download commands
  downloadCommand(program);

  // Assignment commands
  assignmentsCommand(program);

  upnCommands(program);
  miupcCommands(program);

  // API passthrough para LLMs / power users
  program
    .command('api <method> <path>')
    .description('Llamada directa a la REST API (útil para LLMs y scripts)')
    .option('-b, --body <json>', 'Cuerpo JSON para POST/PUT')
    .option('-q, --query <params>', 'Query params (ej: "limit=10&offset=0")')
    .action(async (method: string, apiPath: string, opts) => {
      const normalizedMethod = method.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(normalizedMethod)) {
        throw new Error('Method must be GET, POST, PUT, PATCH, or DELETE');
      }
      assertPublicApiPath(apiPath);
      const session = await loadOrRefreshSession();
      if (!isSessionValid(session)) {
        console.error(JSON.stringify({ error: 'Not authenticated. Run: campus login' }));
        process.exit(1);
      }

      const client = createClient(session!);
      const params = opts.query ? Object.fromEntries(new URLSearchParams(opts.query)) : undefined;
      const data = opts.body ? JSON.parse(opts.body) : undefined;

      try {
        const r = await rawApiRequest(client, normalizedMethod, apiPath, { params, data });
        console.log(JSON.stringify(r.data, null, 2));
      } catch (err: any) {
        console.error(JSON.stringify({ error: err.message, status: err.response?.status, body: err.response?.data }, null, 2));
        process.exit(1);
      }
    });

}
