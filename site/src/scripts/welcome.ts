import { getCampusSession } from './campus-session';
import { universitySetupHref, welcomeReturnPath, WELCOME_PATH } from './university-onboarding';

// Paso tras crear la cuenta: confirma la universidad y sigue a donde iba el alumno.
// No ofrece Plus: la cuenta nueva empieza con un mes gratis al conectar su universidad.

const back = welcomeReturnPath(new URLSearchParams(location.search).get('return')) ?? '/app/asistente/';
const leave = () => location.replace(back);

async function init(): Promise<void> {
  let session;
  try { session = await getCampusSession(); } catch { leave(); return; }
  // La universidad vuelve aquí con el mismo destino.
  if (session.authenticated && !session.universityConfirmed) { location.replace(universitySetupHref(WELCOME_PATH, location.search)); return; }
  leave();
}

void init();
