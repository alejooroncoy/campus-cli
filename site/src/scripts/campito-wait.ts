/** Para los estados de Astro que se actualizan sin React. */
export function showCampitoWait(target: HTMLElement, label: string, scene: 'load' | 'check' | 'write') {
  const loop = document.createElement('campito-loop');
  loop.setAttribute('aria-hidden', 'true');
  loop.setAttribute('scene', scene);
  const row = document.createElement('span');
  row.className = 'campito-wait';
  row.append(loop, label);
  target.replaceChildren(row);
}
