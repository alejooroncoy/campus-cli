import { pendingSummerContact, SUMMER_CONTACT_KEY, SUMMER_CONTACT_VERSION } from '../lib/summer-contact.mjs';

/** Solo esta elección explícita autoriza contacto. El registro y el horario son independientes. */
export function initSummerInterest(resume: boolean, onSession: (authenticated: boolean) => void) {
  const controls = [...document.querySelectorAll<HTMLInputElement>('[data-plus-consent]')];
  const statuses = [...document.querySelectorAll<HTMLElement>('[data-plus-status]')];
  const retries = [...document.querySelectorAll<HTMLButtonElement>('[data-plus-retry]')];
  let authenticated = false, saved = false, revision = 0, draft: boolean | undefined;
  let inFlight: Promise<void> | undefined;
  if (resume) {
    try { draft = pendingSummerContact(localStorage.getItem(SUMMER_CONTACT_KEY)); } catch { /* almacenamiento opcional */ }
  }
  const message = (value: string, retry = false) => { statuses.forEach(node => { node.textContent = value; }); retries.forEach(node => { node.hidden = !retry; }); };
  const sync = () => controls.forEach(control => { control.checked = draft ?? saved; });
  sync();
  const ready = fetch('/api/app/summer-interest/', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000) })
    .then(async response => {
      if (response.status === 401) return;
      if (!response.ok) throw Error('contact_unavailable');
      const preference = await response.json();
      if (typeof preference.consent !== 'boolean' || preference.version !== SUMMER_CONTACT_VERSION) throw Error('contact_invalid');
      authenticated = true; saved = preference.consent; onSession(true); sync();
      if (draft === undefined && saved) message('Autorizaste el contacto por correo sobre Campus Plus para verano. Desmarca la opción para retirarlo.');
    }).catch(() => {
      message('No pudimos consultar tu elección de contacto. Puedes elegirla de nuevo; guardar el horario sigue disponible.');
    });

  async function save(): Promise<void> {
    await ready;
    if (draft === undefined) return;
    if (!authenticated) { message('Tu elección se guardará cuando inicies sesión o crees tu cuenta.'); return; }
    if (inFlight) return inFlight;
    inFlight = (async () => {
      for (;;) {
        const currentRevision = revision, choice = draft!;
        message('Guardando tu elección de contacto…');
        try {
          const response = await fetch('/api/app/summer-interest/', {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ consent: choice, version: SUMMER_CONTACT_VERSION }), signal: AbortSignal.timeout(10000),
          });
          if (response.status === 401) { authenticated = false; onSession(false); throw Error('contact_session'); }
          if (!response.ok) throw Error('contact_save');
          const preference = await response.json();
          if (preference.consent !== choice || preference.version !== SUMMER_CONTACT_VERSION) throw Error('contact_ack');
          saved = choice;
          if (revision !== currentRevision) continue;
          draft = undefined; sync();
          try { localStorage.removeItem(SUMMER_CONTACT_KEY); } catch { /* nada */ }
          message(choice ? 'Guardamos tu autorización. Te contactaremos al correo de tu cuenta sobre Campus Plus para verano.'
            : 'Guardamos tu elección. No te contactaremos por esta promoción.');
          break;
        } catch {
          if (revision !== currentRevision) continue;
          message('No pudimos guardar tu elección de contacto. Puedes reintentar; tu horario se guarda por separado.', true);
          break;
        }
      }
    })().finally(() => { inFlight = undefined; });
    return inFlight;
  }
  controls.forEach(control => control.addEventListener('change', () => {
    draft = control.checked; revision++; sync(); void save();
  }));
  retries.forEach(button => button.addEventListener('click', () => { void save(); }));
  return {
    ready, save,
    authenticated(value: boolean) { authenticated = value; onSession(value); },
    beforeLogin() {
      if (draft === undefined) localStorage.removeItem(SUMMER_CONTACT_KEY);
      else localStorage.setItem(SUMMER_CONTACT_KEY, JSON.stringify({ consent: draft, version: SUMMER_CONTACT_VERSION, at: Date.now() }));
    },
  };
}
