import { createElement } from 'react';

type Scene = 'hello' | 'load' | 'check' | 'write';

export function CampitoLoop({ scene = 'load' }: { scene?: Scene }) {
  return createElement('campito-loop', { key: scene, scene, 'aria-hidden': true });
}

export default function CampitoWait({ scene, label }: { scene?: Scene; label: string }) {
  return <span className="campito-wait" role="status"><CampitoLoop scene={scene} />{label}</span>;
}
