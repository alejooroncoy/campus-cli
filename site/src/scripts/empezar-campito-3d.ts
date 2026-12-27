// El Campito 3D de /empezar: un solo lienzo que se muda al paso visible.
import { DirectionalLight, Group, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHearts, createPetting, enjoy } from './campito-petting';
import { crearCampito, type Pose } from './campito-rig.mjs';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const soft = (x: number) => x * x * (3 - 2 * x);
const back = (x: number) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;

export async function mount() {
  const slots = [...document.querySelectorAll<HTMLElement>('[data-buddy]')];
  if (!slots.length) return;

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(150, 150, false);
  // Las mismas luces del login, para que se vea igual.
  const scene = new Scene();
  scene.add(new HemisphereLight(15071487, 11003647, 1.72));
  for (const [x, y, z, color, strength] of [[3.5, 4.7, 3.1, 16776701, 1.87], [-3, 1.5, 4, 11988735, 0.92], [-1, 3.2, -2.8, 13826303, 2.14], [3, -0.7, -1, 9431551, 0.68]]) {
    const light = new DirectionalLight(color, strength);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const camera = new OrthographicCamera(0, 600, 600, 0, 1, 5000);
  camera.position.z = 2500;

  const gltf = await new GLTFLoader().loadAsync('/assets/empezar/campito-compacto.v1.glb');
  const group = new Group();
  group.add(gltf.scene);
  scene.add(group);
  const rig = crearCampito(gltf.scene);
  const base = { ...rig.reiniciar() };

  const current = () => slots.find((slot) => !slot.closest<HTMLElement>('[data-step]')!.hidden) ?? slots[0];
  const start = performance.now();
  const now = () => (performance.now() - start) / 1000;
  let jumpAt = 0.05;
  let tapAt = -9;
  let side = 0;
  let seen: HTMLElement | null = null;
  addEventListener('campito:entrada', () => { jumpAt = now() + 0.05; });
  addEventListener('pointerdown', (event) => {
    if (!(event.target as Element).closest('.st button, .st a')) return;
    tapAt = now();
    side = clamp((event.clientX / innerWidth - 0.5) * 2.6, -1, 1);
  }, true);

  // Sobarlo con el dedo (solo en pantallas táctiles).
  const petting = createPetting();
  const hearts = slots.map(createHearts);
  for (const slot of slots) {
    slot.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch') return;
      const area = slot.getBoundingClientRect();
      petting.stroke(event.clientX - area.left - area.width / 2, event.clientY - area.top - area.height / 2, area.width * 0.4);
    });
    slot.addEventListener('pointerleave', () => petting.leave());
  }
  let before = 0;

  renderer.setAnimationLoop(() => {
    const t = now();
    const dt = Math.min(0.05, t - before);
    before = t;
    const { feel, side: hand } = petting.update(dt);
    const slot = current();
    if (slot !== seen) {
      slot.replaceChildren(renderer.domElement);
      // En el primer montaje no salta dos veces.
      if (seen) jumpAt = t;
      seen = slot;
    }
    const p: Pose = { ...base, squash: Math.sin(t * 2.4) * 1.2 };
    // Saluda al llegar y cada tanto.
    const beat = (t - jumpAt - 0.6) % 7;
    if (t - jumpAt > 0.6 && beat < 2 && feel < 0.3) {
      const raise = back(ramp(beat, 0, 0.4)) * (1 - soft(ramp(beat, 1.7, 2)));
      const force = ramp(beat, 0.25, 0.45) * (1 - ramp(beat, 1.5, 1.75));
      p.armL += 92 * raise + Math.sin(beat * 9) * 5 * force;
      p.bendL = Math.sin(beat * 9 - 0.4) * 22 * force;
      p.handL = Math.sin(beat * 9 - 1) * 24 * force;
      p.tilt = -4 * raise;
    }
    // Mira lo que se toca.
    const look = soft(ramp(t, tapAt, tapAt + 0.15)) * (1 - soft(ramp(t, tapAt + 0.7, tapAt + 1)));
    const gaze = side * look;
    p.head = gaze * 16;
    if (look) { p.nod = look * 14; p.smile = look * 100; }
    const k = ramp(t, jumpAt, jumpAt + 0.45);
    let jump = 0;
    if (k > 0 && k < 1) { jump = Math.sin(k * Math.PI) * 90; p.squash += 9 * Math.sin(k * Math.PI); }
    if (t > jumpAt + 0.45 && t < jumpAt + 0.8) p.squash -= 14 * (1 - ramp(t, jumpAt + 0.45, jumpAt + 0.8));
    p.eyeL = p.eyeR = Math.max(0, 100 * (1 - Math.abs((t % 3.3) - 1.2) / 0.09));
    enjoy(p, feel, hand, t);
    rig.posar(p, true);
    for (const eye of [rig.huesos.OjoL, rig.huesos.OjoR]) {
      eye.position.x += gaze * 0.035;
      eye.position.y -= look * 0.03;
    }
    group.position.set(300, 90 + jump, 0);
    group.scale.setScalar(188);
    hearts[slots.indexOf(slot)](dt, feel, slot.clientWidth / 2, slot.clientHeight * 0.2, slot.clientWidth * 0.6);
    renderer.render(scene, camera);
  });
}
