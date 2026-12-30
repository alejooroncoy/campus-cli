/**
 * Las caricias a Campito (en el celular): se juntan al pasarle el dedo de un lado a otro y se le pasan solas.
 * Lo usan el login y /empezar.
 */
import type { Pose } from './campito-rig.mjs';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function createPetting() {
  let level = 0;
  let feel = 0;
  let side = 0;
  let toward = 0;
  let idle = 9;
  let last: { x: number; y: number } | null = null;
  return {
    /** Un movimiento sobre él, medido desde su centro. */
    stroke(x: number, y: number, radius: number) {
      const step = last ? Math.hypot(x - last.x, y - last.y) : 0;
      last = { x, y };
      toward = clamp(x / radius, -1, 1);
      // Un salto grande del puntero no es una caricia.
      if (!step || step > radius) return;
      level = Math.min(1.7, level + step / (radius * 3.2));
      idle = 0;
    },
    /** La mano se fue. */
    leave() { last = null; },
    /** Cuánto lo está sintiendo (de 0 a 1) y de qué lado está la mano. */
    update(dt: number) {
      idle += dt;
      if (idle > 0.25) level = Math.max(0, level - dt * 0.8);
      // Pasar de largo no basta: recién se nota a partir de un par de idas y vueltas.
      const goal = clamp((level - 0.35) / 0.65, 0, 1);
      feel += (goal - feel) * (1 - Math.exp(-9 * dt));
      side += (toward - side) * (1 - Math.exp(-7 * dt));
      return { feel: feel < 0.01 ? 0 : feel, side };
    },
  };
}

/** Ojitos cerrados, sonrisa, la cabeza hacia la mano y un temblorcito de gusto. */
export function enjoy(pose: Pose, feel: number, side: number, seconds: number) {
  if (!feel) return;
  pose.eyeL = Math.max(pose.eyeL || 0, 94 * feel);
  pose.eyeR = Math.max(pose.eyeR || 0, 94 * feel);
  pose.smile = Math.max(pose.smile || 0, 100 * feel);
  pose.round = (pose.round || 0) * (1 - feel);
  pose.tilt = (pose.tilt || 0) - side * 13 * feel;
  pose.lean = (pose.lean || 0) - side * 9 * feel;
  pose.nod = (pose.nod || 0) + 6 * feel;
  pose.squash = (pose.squash || 0) + (Math.sin(seconds * 14) * 3.5 - 3) * feel;
  // Los bracitos se le levantan y se mecen.
  const sway = Math.sin(seconds * 7) * 8;
  pose.armL = (pose.armL || 0) + (30 + sway) * feel;
  pose.armR = (pose.armR || 0) + (30 - sway) * feel;
}

/** Los corazoncitos que suelta mientras le gusta. */
export function createHearts(container: HTMLElement) {
  let wait = 0;
  return (dt: number, feel: number, left: number, top: number, spread: number) => {
    wait -= dt;
    if (feel < 0.6 || wait > 0) return;
    wait = 0.24;
    const heart = document.createElement('span');
    heart.textContent = '♥';
    heart.setAttribute('aria-hidden', 'true');
    const x = left + (Math.random() - 0.5) * spread;
    Object.assign(heart.style, {
      position: 'absolute', left: `${x}px`, top: `${top}px`, zIndex: '5', translate: '-50% -50%', pointerEvents: 'none',
      color: Math.random() < 0.5 ? '#ff6b8a' : '#17b6e7', fontSize: `${14 + Math.random() * 10}px`, lineHeight: '1',
    });
    container.append(heart);
    heart.animate([
      { transform: 'translate(0, 0) scale(.4)', opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { transform: `translate(${(Math.random() - 0.5) * 36}px, -64px) scale(1.1)`, opacity: 0 },
    ], { duration: 1000, easing: 'ease-out' }).onfinish = () => heart.remove();
  };
}
