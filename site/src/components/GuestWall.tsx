import { useEffect, useState } from 'react';
import { CHARACTER_NAME } from '../lib/character.mjs';
import { experimentVariant, track } from '../scripts/analytics';
import CharacterGreeting from './CharacterGreeting';

// Muro del asistente para quien aún no tiene cuenta. El experimento `guest-wall-preview`
// compara el muro actual (control) con uno que enseña, antes de pedir la cuenta, qué
// responde la IA cuando conoce tus cursos. Sin el flag en PostHog (o sin respuesta a
// tiempo) todos ven el control, igual que antes.
type Variant = 'control' | 'preview';

export default function GuestWall({ question, loginHref, onStart }: { question: string; loginHref: string; onStart: () => void }) {
  const [variant, setVariant] = useState<Variant | 'pending'>('pending');

  useEffect(() => {
    let active = true;
    void experimentVariant('guest-wall-preview', 700).catch(() => 'control').then(value => {
      if (!active) return;
      const resolved: Variant = value === 'preview' ? 'preview' : 'control';
      setVariant(resolved);
      track('campus_guest_wall_viewed', { guest_wall_variant: resolved });
    });
    return () => { active = false; };
  }, []);

  const click = () => {
    onStart();
    if (variant !== 'pending') track('campus_guest_wall_cta_clicked', { guest_wall_variant: variant });
  };
  const saved = question.trim();

  return <div className="app-profes-layout">
    <section className="app-profile-entry" aria-labelledby="assistant-login-title" data-guest-wall={variant}>
      <div className="app-profile-entry__content">
        {variant === 'preview' ? <>
          <p className="app-profile-entry__eyebrow">TU CUENTA GRATIS · CAMPUS FREE</p>
          <h1 id="assistant-login-title">Tu IA, con tus cursos, notas y horario.</h1>
          <p className="app-profile-entry__lead">Crea tu cuenta gratis o inicia sesión. Campus Free incluye 25 consultas de bienvenida.</p>
          <figure className="app-wall-example" aria-label="Ejemplo ilustrativo de una respuesta">
            <figcaption>Ejemplo ilustrativo</figcaption>
            <p className="app-wall-example__q">¿Qué nota necesito en el final de Estadística?</p>
            <p className="app-wall-example__a">Con tu PC1 y tu PC2, te basta un 11.</p>
          </figure>
          {saved ? <p className="app-profile-entry__question" data-saved-question><span>Tu pregunta queda guardada para cuando entres:</span> «{saved}»</p> : null}
          <a className="app-button app-profile-entry__button" onClick={click} href={loginHref}>Crear cuenta o iniciar sesión</a>
          <p className="app-profile-entry__note">Las consultas de bienvenida no se renuevan cada mes.</p>
        </> : <>
          <p className="app-profile-entry__eyebrow">TU CUENTA GRATIS · CAMPUS FREE</p>
          <h1 id="assistant-login-title">Entra para hablar con {CHARACTER_NAME}.</h1>
          <p className="app-profile-entry__lead">Crea tu cuenta gratis o inicia sesión. Campus Free incluye 25 consultas de bienvenida.</p>
          {saved ? <p className="app-profile-entry__question" data-saved-question><span>Tu pregunta queda guardada para cuando entres:</span> «{saved}»</p> : null}
          <a className="app-button app-profile-entry__button" onClick={click} href={loginHref}>Crear cuenta o iniciar sesión</a>
          <p className="app-profile-entry__note">Las consultas de bienvenida no se renuevan cada mes.</p>
        </>}
        <CharacterGreeting className="app-profile-entry__campu" />
      </div>
    </section>
  </div>;
}
