import { getCampusSession } from './campus-session';
import { blackboardEntryOrigin, blackboardEntryCookie, readBlackboardEntry, rememberBlackboardEntry, forgetBlackboardEntry } from './blackboard-entry';

class OnboardingError extends Error {}

export function mountBlackboardOnboarding(): void {
  const root = document.querySelector<HTMLElement>('[data-blackboard-onboarding]');
  const guide = document.querySelector<HTMLElement>('[data-connector-guide]');
  let origin = readBlackboardEntry();
  if (!root || !guide || !origin || root.dataset.bound) return;
  root.dataset.bound = 'true';
  root.hidden = false;
  guide.hidden = true;
  const title = root.querySelector<HTMLElement>('[data-onboarding-title]')!;
  const description = root.querySelector<HTMLElement>('[data-onboarding-description]')!;
  const domain = root.querySelector<HTMLElement>('[data-onboarding-domain]')!;
  const status = root.querySelector<HTMLElement>('[data-onboarding-status]')!;
  const account = root.querySelector<HTMLAnchorElement>('[data-onboarding-account]')!;
  const accountLabel = root.querySelector<HTMLElement>('[data-onboarding-account-label]')!;
  const existing = root.querySelector<HTMLElement>('[data-onboarding-existing]')!;
  const choose = root.querySelector<HTMLButtonElement>('[data-onboarding-choose]')!;
  const retry = root.querySelector<HTMLButtonElement>('[data-onboarding-retry]')!;
  const note = root.querySelector<HTMLElement>('[data-onboarding-note]')!;
  const icon = root.querySelector<SVGUseElement>('[data-onboarding-icon]')!;
  let runId = 0;
  const render = (state: string, heading: string, detail: string, step: number) => {
    root.dataset.state = state;
    status.setAttribute('aria-busy', String(state === 'searching'));
    title.textContent = heading;
    description.textContent = detail;
    domain.textContent = new URL(origin!).hostname;
    icon.setAttribute('href', `/assets/lucide.svg#${state === 'searching' ? 'search' : state === 'error' ? 'circle-alert' : 'check'}`);
    root.querySelectorAll('.blackboard-steps li').forEach((item, index) => {
      if (index === step - 1) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
    account.hidden = existing.hidden = choose.hidden = retry.hidden = note.hidden = true;
  };
  const run = async () => {
    const id = ++runId;
    render('searching', 'Buscando tu aula virtual…', 'Revisamos tu aula virtual y cómo inicias sesión.', 1);
    const sessionPromise = getCampusSession(true).catch(() => null);
    try {
      const relay = import.meta.env.PUBLIC_CAMPUS_RELAY_ORIGIN || 'https://mcp.campuscli.com';
      const response = await fetch(`${relay}/v1/university-preview`, {
        method: 'POST', credentials: 'omit', headers: {'content-type': 'application/json'},
        body: JSON.stringify({url: origin}), signal: AbortSignal.timeout(60_000),
      });
      const result = await response.json();
      if (!response.ok) throw new OnboardingError(typeof result.error === 'string' ? result.error : 'No pudimos abrir tu aula virtual. Revisa el link e inténtalo otra vez.');
      const canonical = typeof result.origin === 'string' ? blackboardEntryOrigin(result.origin) : null;
      if (result.status !== 'found' || !canonical) throw new OnboardingError('No pudimos confirmar esa aula virtual. Inténtalo otra vez.');
      if (id !== runId || !root.isConnected) return;
      if (result.provider === 'moodle') {
        const path = result.sitePath;
        if (typeof path !== 'string' || !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(path) || path.length > 256
          || canonical !== new URL(origin!).origin) throw new OnboardingError('La dirección de Moodle no coincide con tu enlace.');
        origin = canonical + path + 'login/index.php';
        render('found', 'Encontramos tu Moodle.', 'En tu computadora, cambia XX por el código de dos letras de tu país y ejecuta este comando en la terminal.', 2);
        domain.textContent = 'campus login --university-url ' + origin + ' --country XX';
        note.textContent = 'Confirma la dirección del aula antes de entrar. Una vez conectada, puedes elegir tu IA.';
        note.hidden = choose.hidden = false;
        return;
      }
      origin = canonical;
      rememberBlackboardEntry(origin);
      document.cookie = blackboardEntryCookie(origin, location.hostname, location.protocol === 'https:');
      const session = await sessionPromise;
      if (id !== runId || !root.isConnected) return;
      if (session?.accessBlocked || session?.accessUnavailable) throw new OnboardingError('No pudimos comprobar el acceso de tu cuenta. Revisa tu cuenta o vuelve a intentarlo.');
      if (session?.authenticated) {
        const checked = await fetch('/api/app/blackboard/connection/', {credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20_000)});
        const connection = await checked.json();
        if (id !== runId || !root.isConnected) return;
        if (!checked.ok || connection.status === 'unavailable') throw new OnboardingError('Encontramos tu Blackboard, pero no pudimos comprobar tu conexión. Vuelve a intentarlo.');
        if (connection.status === 'connected') {
          const connectedOrigin = typeof connection.origin === 'string' ? blackboardEntryOrigin(connection.origin) : null;
          if (!connectedOrigin) throw new OnboardingError('Tu cuenta tiene una conexión, pero no pudimos confirmar su universidad. Vuelve a comprobarla.');
          if (connectedOrigin !== origin) {
            render('conflict', 'Tu cuenta tiene otro Blackboard.', `Ya está conectada a ${new URL(connectedOrigin).hostname}. Revisa esa conexión antes de cambiar de universidad.`, 2);
            accountLabel.textContent = 'Revisar mi cuenta'; account.href = '/app/perfil/'; account.hidden = false;
            return;
          }
          render('connected', 'Tu universidad ya está conectada.', 'Verificamos tu acceso y tus cursos. Ahora elige la IA en la que quieres usar Campus.', 3);
          choose.hidden = false;
          return;
        }
        if (!['connection_required', 'login_required'].includes(connection.status)) throw new OnboardingError('No pudimos comprobar tu conexión. Inténtalo otra vez.');
      }
      render('found', 'Encontramos tu Blackboard.', session?.authenticated ? 'Ahora conecta tu universidad con su acceso oficial.' : 'Crea tu cuenta gratis para guardar la conexión y continuar.', 2);
      account.href = '/api/app/auth/start/?connect=blackboard&return=%2Fapp%2Fcopilot%2F';
      accountLabel.textContent = session?.authenticated ? 'Conectar mi universidad' : 'Crear mi cuenta gratis';
      account.hidden = false;
      existing.hidden = Boolean(session?.authenticated);
      note.hidden = false;
    } catch (error) {
      if (id !== runId || !root.isConnected) return;
      render('error', 'No pudimos revisar esa aula virtual.', error instanceof OnboardingError ? error.message : 'No pudimos abrir tu aula virtual. Revisa tu conexión e inténtalo otra vez.', 1);
      retry.hidden = false;
    }
  };
  retry.addEventListener('click', () => { void run(); });
  root.querySelector('[data-onboarding-change]')?.addEventListener('click', () => { forgetBlackboardEntry(); });
  choose.addEventListener('click', () => {
    ++runId; forgetBlackboardEntry(); root.hidden = true; guide.hidden = false;
    const heading = guide.querySelector<HTMLElement>('#connector-options-title');
    heading?.setAttribute('tabindex', '-1'); heading?.focus();
    heading?.scrollIntoView({block: 'start', behavior: 'auto'});
  });
  void run();
}
