// El 3D de /empezar carga aparte, después del video de entrada (public/entrada.js).
// Sin movimiento o sin WebGL queda el dibujo fijo.
const intro = (window as Window & { campitoEntrada?: Promise<void> }).campitoEntrada;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  Promise.resolve(intro).then(() => import('./empezar-campito-3d')).then((scene) => scene.mount()).catch(() => {});
}
