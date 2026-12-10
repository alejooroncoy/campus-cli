import { useEffect } from 'react';
import { CHARACTER_NAME } from '../lib/character.mjs';
import { track } from '../scripts/analytics';
import CharacterGreeting from './CharacterGreeting';

// La entrada muestra el ejemplo sin esperar flags. La etiqueta nueva mantiene
// separados estos accesos de los brazos históricos del experimento del muro.
const variant = 'example';

export default function GuestWall({ question, loginHref, onStart }: { question: string; loginHref: string; onStart: () => void }) {
  useEffect(() => {
    track('campus_guest_wall_viewed', { guest_wall_variant: variant });
  }, []);

  const click = () => {
    onStart();
    track('campus_guest_wall_cta_clicked', { guest_wall_variant: variant });
  };
  const saved = question.trim();

  return <div className="app-profes-layout">
    <section className="app-profile-entry app-assistant-entry" aria-labelledby="assistant-login-title" data-guest-wall={variant}>
      <div className="app-profile-entry__content">
        <h1 id="assistant-login-title">Tu ciclo, más claro con {CHARACTER_NAME}.</h1>
        <p className="app-profile-entry__lead">Consulta tus cursos, notas y entregas en un solo lugar.</p>
        <figure className="app-assistant-example" aria-label={`Ejemplo de una consulta a ${CHARACTER_NAME}`}>
          <figcaption>Ejemplo ilustrativo</figcaption>
          <p className="app-assistant-example__question">¿Qué nota necesito en el final?</p>
          <div className="app-assistant-example__answer">
            <strong>{CHARACTER_NAME}</strong>
            <p>Si llevas <strong>14 de promedio (60%)</strong>, necesitas <strong>11,5 en el final (40%)</strong> para llegar a 13.</p>
          </div>
        </figure>
        {saved ? <p className="app-profile-entry__question" data-saved-question><span>Tu pregunta queda guardada para cuando entres:</span> «{saved}»</p> : null}
        <p className="app-assistant-entry__free">Campus Free incluye 25 consultas de bienvenida.</p>
        <a className="app-button app-profile-entry__button" onClick={click} href={loginHref}>
          Crear cuenta gratis
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><use href="/assets/lucide.svg#arrow-right" /></svg>
        </a>
        <p className="app-profile-entry__first-time"><a className="app-text-link" onClick={click} href={loginHref}>¿Ya tienes cuenta? Iniciar sesión</a></p>
        <p className="app-profile-entry__note">Las consultas de bienvenida no se renuevan cada mes.</p>
        <CharacterGreeting size={96} className="app-profile-entry__campu" />
      </div>
    </section>
  </div>;
}
