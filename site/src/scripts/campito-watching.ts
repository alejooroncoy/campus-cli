// El Campito 3D atento de Novedades: mientras no puede revisar, está pendiente de ti.
import { DirectionalLight, Group, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHearts, createPetting, enjoy } from './campito-petting';
import { crearCampito, type Pose } from './campito-rig.mjs';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

/** Monta a Campito en `slot` y devuelve cómo desmontarlo. El ánimo se lee de
 * `data-mood`: "connect" y "renew" señalan el botón, "plus" da saltitos y el
 * resto mira a los lados. */
export async function watch(slot: HTMLElement): Promise<() => void> {
  const gltf = await new GLTFLoader().loadAsync('/assets/empezar/campito-compacto.v1.glb');
  if (!slot.isConnected) return () => {};
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(260, 150, false);
  // Las mismas luces del login, para que se vea igual.
  const scene = new Scene();
  scene.add(new HemisphereLight(15071487, 11003647, 1.72));
  for (const [x, y, z, color, strength] of [[3.5, 4.7, 3.1, 16776701, 1.87], [-3, 1.5, 4, 11988735, 0.92], [-1, 3.2, -2.8, 13826303, 2.14], [3, -0.7, -1, 9431551, 0.68]]) {
    const light = new DirectionalLight(color, strength);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const camera = new OrthographicCamera(0, 1040, 600, 0, 1, 5000);
  camera.position.z = 2500;
  const group = new Group();
  group.add(gltf.scene);
  scene.add(group);
  const rig = crearCampito(gltf.scene);
  const base = { ...rig.reiniciar() };
  // Sigue al puntero con la mirada; si nadie se mueve, mira según su ánimo.
  let aim = 0;
  let aimedAt = -9;
  const start = performance.now();
  const now = () => (performance.now() - start) / 1000;
  const follow = (event: PointerEvent) => {
    const area = slot.getBoundingClientRect();
    aim = clamp((event.clientX - area.left - area.width / 2) / (innerWidth / 3), -1, 1);
    aimedAt = now();
  };
  addEventListener('pointermove', follow);
  addEventListener('pointerdown', follow);

  // Sobarlo con el dedo (solo en pantallas táctiles).
  const petting = createPetting();
  const hearts = createHearts(slot);
  const stroke = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return;
    const area = slot.getBoundingClientRect();
    petting.stroke(event.clientX - area.left - area.width / 2, event.clientY - area.top - area.height / 2, area.width * 0.4);
  };
  const leave = () => petting.leave();
  slot.addEventListener('pointermove', stroke);
  slot.addEventListener('pointerleave', leave);

  let before = 0;
  let gaze = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    renderer.setAnimationLoop(null);
    removeEventListener('pointermove', follow);
    removeEventListener('pointerdown', follow);
    slot.removeEventListener('pointermove', stroke);
    slot.removeEventListener('pointerleave', leave);
    renderer.dispose();
    renderer.forceContextLoss();
  };
  slot.replaceChildren(renderer.domElement);
  renderer.setAnimationLoop(() => {
    // Al cambiar de página Astro quita el nodo sin desmontar React.
    if (!slot.isConnected) return stop();
    const t = now();
    const dt = Math.min(0.05, t - before);
    before = t;
    const { feel, side } = petting.update(dt);
    const mood = slot.dataset.mood;
    const calls = mood === 'connect' || mood === 'renew';
    const own = calls || mood === 'plus' ? 0 : Math.sin(t * 0.9) * 0.7;
    gaze += ((t - aimedAt < 2.5 ? aim : own) - gaze) * Math.min(1, dt * 6);
    const p: Pose = { ...base, squash: Math.sin(t * 2.4) * 1.2 };
    p.head = gaze * 16;
    // Cada pocos segundos: saluda y baja la vista al botón, o da un saltito.
    const beat = t % 6;
    let jump = 0;
    if (feel < 0.3) {
      if (calls && beat < 2) {
        const raise = ramp(beat, 0, 0.35) * (1 - ramp(beat, 1.6, 2));
        p.armL += 92 * raise;
        p.bendL = Math.sin(beat * 9) * 20 * raise;
        p.tilt = -4 * raise;
        p.smile = raise * 100;
      } else if (calls && beat > 2.4 && beat < 4) {
        const down = ramp(beat, 2.4, 2.7) * (1 - ramp(beat, 3.6, 4));
        p.nod = down * 16;
      } else if (mood === 'plus' && beat < 0.5) {
        jump = Math.sin((beat / 0.5) * Math.PI) * 60;
        p.squash += 9 * Math.sin((beat / 0.5) * Math.PI);
        p.smile = 100;
      }
    }
    p.eyeL = p.eyeR = Math.max(0, 100 * (1 - Math.abs((t % 3.3) - 1.2) / 0.09));
    enjoy(p, feel, side, t);
    rig.posar(p, true);
    for (const eye of [rig.huesos.OjoL, rig.huesos.OjoR]) eye.position.x += gaze * 0.035;
    group.position.set(520, 90 + jump, 0);
    group.scale.setScalar(188);
    hearts(dt, feel, slot.clientWidth / 2, slot.clientHeight * 0.2, slot.clientWidth * 0.6);
    renderer.render(scene, camera);
  });
  return stop;
}
