// El panel del login en 3D: Campito (su rig v2 y su controlador) y las IA como bolas.
import {
  CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3,
  OrthographicCamera, PlaneGeometry, Scene, SphereGeometry, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHearts, createPetting, enjoy } from './campito-petting';
import { crearCampito, type Pose } from './campito-rig.mjs';

const smooth = (from: number, to: number, t: number) => {
  const x = Math.min(Math.max((t - from) / (to - from), 0), 1);
  return x * x * (3 - 2 * x);
};
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
/** Acerca un valor a su destino sin depender de los cuadros por segundo. */
const toward = (value: number, goal: number, speed: number, dt: number) => value + (goal - value) * (1 - Math.exp(-speed * dt));
const DEGREE = Math.PI / 180;
/** Lo que dice Campito al saludar, una frase por turno. */
const PHRASES = [
  '¡Holi! ¿Preparado para esta aventura?',
  '¡Holi! ¿Listo para un ciclo sin sustos?',
  '¡Qué bueno verte! ¿Vemos qué toca hoy?',
  '¡Holi! Tu IA ya quiere conocer tus cursos.',
  '¡Psst! Entra, que no se te pase ninguna entrega.',
];
/** Lo que dice cuando lo soban, una frase por tanda de caricias. */
const PETTED = ['Jiji, qué rico.', 'Mmm, ahí, ahí…', '¡Me haces cosquillas!'];
/** En el celular saluda cada tantos segundos; en la compu, un saludo dura esto. */
const PHONE_TURN = 6;
const HELLO = 4.2;
/** En pantalla salta el doble que en el rig, para alcanzar las IA. */
const HOP = 2;

/** Un plano con algo dibujado en canvas 2D: logo, nombre o halo. */
const drawn = (width: number, height: number, paint: (context: CanvasRenderingContext2D) => void) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
};

export async function mountCampito(panel: HTMLElement) {
  const box = panel.querySelector<HTMLElement>('[data-buddy]')!;
  const shadow = box.querySelector<HTMLElement>('.lg-shadow')!;
  /** El mensajito que sale cuando saluda. */
  const say = document.createElement('p');
  say.className = 'lg-say';
  panel.append(say);
  const items = [...panel.querySelectorAll<HTMLElement>('[data-ai]')];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** En el celular no hay juego: solo Campito saludando. */
  const phone = matchMedia('(max-width: 899px)');

  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  // Las mismas luces del estudio de poses, para que se vea igual.
  const scene = new Scene();
  scene.add(new HemisphereLight(15071487, 11003647, 1.72));
  for (const [x, y, z, color, strength] of [[3.5, 4.7, 3.1, 16776701, 1.87], [-3, 1.5, 4, 11988735, 0.92], [-1, 3.2, -2.8, 13826303, 2.14], [3, -0.7, -1, 9431551, 0.68]]) {
    const light = new DirectionalLight(color, strength);
    light.position.set(x, y, z);
    scene.add(light);
  }

  // La cámara mide en píxeles CSS, con el origen abajo a la izquierda.
  const camera = new OrthographicCamera(0, 1, 1, 0, 1, 5000);
  camera.position.z = 2500;

  const [gltf] = await Promise.all([
    new GLTFLoader().loadAsync('/assets/campu/campito-juego.glb'),
    ...items.map((item) => item.querySelector('img')!.decode()),
    document.fonts.ready,
  ]);
  const model = gltf.scene;
  const campito = new Group();
  campito.add(model);
  scene.add(campito);
  const rig = crearCampito(model);
  /** Segundos que faltan de saludo. */
  let hello = 0;
  let turn = -1;
  const greet = () => { if (hello <= 0) turn += 1; hello = HELLO; };

  const sphere = new SphereGeometry(1, 48, 32);
  const balls = items.map((item, index) => {
    const image = item.querySelector('img')!;
    const group = new Group();
    const body = new Mesh(sphere, new MeshStandardMaterial({ color: 0xe9eff3, emissive: 0x5b6166, roughness: 0.3 }));
    const logo = drawn(256, 256, (context) => context.drawImage(image, 0, 0, 256, 256));
    logo.position.z = 1.02;
    logo.scale.set(1.15, 1.15, 1);
    group.add(body, logo);
    const halo = drawn(256, 256, (context) => {
      const glow = context.createRadialGradient(128, 128, 50, 128, 128, 128);
      glow.addColorStop(0, '#17b6e7ff');
      glow.addColorStop(1, '#17b6e700');
      context.fillStyle = glow;
      context.fillRect(0, 0, 256, 256);
    });
    const name = drawn(256, 64, (context) => {
      context.font = '400 32px "Campus Sans", system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = '#e4f3fb';
      context.fillText(item.textContent!.trim(), 128, 32);
    });
    scene.add(halo, group, name);
    return { item, group, halo, name, index, x: 0, y: 0, vx: 0, vy: 0, homeX: 0, homeY: 0, r: 30, free: 0, spin: 0 };
  });

  let width = 1;
  let height = 1;
  let size = 250;
  let ground = 0;
  let middle = 0;
  /** Dónde está Campito, en píxeles, respecto a su sitio. */
  const buddy = { x: 0, y: 0, vx: 0, vy: 0, happy: 0 };
  /** Lo que se le suma a la caminata del rig: a dónde lo arrastraron y cuánto sigue en el aire. */
  let offset = 0;
  let lift = 0;
  let fall = 0;
  let jumping = 0;
  let pose: Pose = rig.reiniciar();
  const keys = new Set<string>();
  let walkTo: number | null = null;
  /**
   * Cómo se distrae: se fija en una IA, mira otra, se emociona, se acerca despacito, se agacha, salta, falla
   * y se queda mirando. Los tiempos cambian cada vez para que no parezca una lista.
   */
  type Mode = 'notice' | 'excited' | 'stalk' | 'crouch' | 'pounce' | 'miss';
  type Ball = (typeof balls)[number];
  let chase: { ball: Ball; other: Ball; mode: Mode; time: number; length: number } | null = null;
  let pause = 0.6;
  let plays = 2;
  let last = -1;
  let excite = 0;
  let crouch = 0;
  let puzzled = 0;
  const between = (from: number, to: number) => from + Math.random() * (to - from);
  /** Una IA se mueve sola y le llama la atención. */
  const notice = () => {
    const others = balls.filter((ball) => ball.index !== last);
    const ball = others[Math.floor(Math.random() * others.length)];
    const rest = balls.filter((b) => b !== ball);
    last = ball.index;
    ball.vy += 190;
    ball.vx += between(-90, 90);
    chase = { ball, other: rest[Math.floor(Math.random() * rest.length)], mode: 'notice', time: 0, length: between(1.1, 1.8) };
  };
  let reach = 0;
  let chaseSteer = 0;
  let lit = 0;
  let hovering = false;
  const petting = createPetting();
  const hearts = createHearts(panel);
  let petted = { feel: 0, side: 0 };
  let caress = -1;
  let wasPetted = false;

  const layout = (first = false) => {
    const area = panel.getBoundingClientRect();
    width = panel.clientWidth;
    height = panel.clientHeight;
    for (const ball of balls) {
      const spot = ball.item.querySelector('span')!.getBoundingClientRect();
      ball.homeX = spot.left + spot.width / 2 - area.left;
      ball.homeY = area.bottom - (spot.top + spot.height / 2);
      ball.r = spot.width / 2;
      if (first) { ball.x = ball.homeX; ball.y = ball.homeY; }
    }
    const spot = box.getBoundingClientRect();
    size = spot.width;
    middle = spot.left + spot.width / 2 - area.left;
    ground = area.bottom - spot.bottom + size * 0.03;
    camera.right = width;
    camera.top = height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };

  /** Escala del modelo: su altura es de unas 2,1 unidades. */
  const unit = () => size / 2.7;
  /** Centro y radio del cuerpo de Campito, para chocar y para agarrarlo. */
  const body = () => ({ x: middle + buddy.x, y: ground + buddy.y + 1.12 * unit(), r: 1.02 * unit() });

  /** El rig toma impulso y despega solo; basta con pedirlo un instante. */
  const jump = () => { if (buddy.y <= 0) jumping = 0.14; };

  // --- Agarrar y lanzar ---
  type Held = { target: (typeof balls)[number] | typeof buddy; dx: number; dy: number; startX: number; startY: number; moved: boolean; pointer: number };
  let held: Held | null = null;
  const point = (event: { clientX: number; clientY: number }) => {
    const area = panel.getBoundingClientRect();
    return { x: event.clientX - area.left, y: area.bottom - event.clientY };
  };
  const pick = ({ x, y }: { x: number; y: number }) => {
    const ball = balls.find((b) => Math.hypot(x - b.x, y - b.y) < b.r + 10);
    if (ball) return ball;
    const b = body();
    return Math.hypot(x - b.x, y - b.y) < b.r ? buddy : null;
  };
  const canvas = renderer.domElement;
  let tap: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    const at = point(event);
    const target = pick(at);
    // Tocar un espacio vacío lo manda caminando hasta ahí.
    if (!target) { tap = at; return; }
    held = { target, dx: target.x - at.x, dy: target.y - at.y, startX: at.x, startY: at.y, moved: false, pointer: event.pointerId };
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    target.vx = 0;
    target.vy = 0;
  });
  // Sobarlo es solo en el celular: ahí el lienzo no recibe toques y el dedo cae sobre su sitio.
  box.addEventListener('pointermove', (event) => {
    if (!phone.matches || event.pointerType !== 'touch') return;
    const at = point(event);
    const b = body();
    petting.stroke(at.x - b.x, at.y - b.y, b.r);
  });
  box.addEventListener('pointerleave', () => petting.leave());
  let drag = { x: 0, y: 0 };
  canvas.addEventListener('pointermove', (event) => {
    const at = point(event);
    if (!held) { canvas.style.cursor = pick(at) ? 'grab' : ''; return; }
    if (event.pointerId !== held.pointer) return;
    if (Math.hypot(at.x - held.startX, at.y - held.startY) > 6) held.moved = true;
    drag = at;
  });
  const release = (event: PointerEvent) => {
    if (tap && event.type === 'pointerup' && Math.hypot(point(event).x - tap.x, point(event).y - tap.y) < 10) {
      walkTo = tap.x - middle;
    }
    tap = null;
    if (!held || event.pointerId !== held.pointer) return;
    const { target, moved } = held;
    held = null;
    canvas.style.cursor = '';
    if ('homeX' in target) {
      // Un toque sin arrastrar la hace saltar; al lanzarla cae y vuelve sola.
      if (!moved) { target.vy = 520; target.vx = (Math.random() - 0.5) * 420; }
      target.free = 2.2;
    } else if (!moved) { greet(); jump(); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  const codes: Record<string, string> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump' };
  addEventListener('keydown', (event) => {
    const key = codes[event.code];
    // Sobre un enlace, el espacio y las flechas siguen haciendo lo suyo.
    if (phone.matches || !key || event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).closest?.('a, button, input')) return;
    event.preventDefault();
    keys.add(key);
    walkTo = null;
    if (key === 'jump' && !event.repeat) jump();
  });
  addEventListener('keyup', (event) => keys.delete(codes[event.code]));
  addEventListener('blur', () => keys.clear());
  // En el celular la página solo deja de desplazarse si el dedo cae sobre algo que se agarra.
  canvas.addEventListener('touchstart', (event) => { if (pick(point(event.touches[0]))) event.preventDefault(); }, { passive: false });

  const move = (dt: number) => {
    if (held) {
      const { target, dx, dy, moved } = held;
      if (moved) {
        const x = drag.x + dx;
        const y = drag.y + dy;
        // La velocidad del arrastre es la del lanzamiento.
        target.vx = clamp((x - target.x) / dt, -1800, 1800);
        target.vy = clamp((y - target.y) / dt, -1800, 1800);
        target.x = x;
        target.y = 'homeX' in target ? y : Math.max(0, y);
      }
    }
    for (const ball of balls) {
      if (held?.target !== ball) {
        ball.free = Math.max(0, ball.free - dt);
        // Recién lanzada manda la gravedad; después un resorte la devuelve a su sitio.
        const pull = 1 - smooth(0.2, 2.2, ball.free);
        ball.vx += ((ball.homeX - ball.x) * 16 * pull - ball.vx * (0.4 + 2.2 * pull)) * dt;
        ball.vy += ((ball.homeY - ball.y) * 16 * pull - ball.vy * (0.4 + 2.2 * pull) - 900 * (1 - pull)) * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx) * 0.8; }
        if (ball.x > width - ball.r) { ball.x = width - ball.r; ball.vx = -Math.abs(ball.vx) * 0.8; }
        if (ball.y < ball.r) { ball.y = ball.r; ball.vy = Math.abs(ball.vy) * 0.8; }
        if (ball.y > height - ball.r) { ball.y = height - ball.r; ball.vy = -Math.abs(ball.vy) * 0.8; }
      }
      ball.spin += (clamp(ball.vx / 1800, -0.5, 0.5) - ball.spin) * Math.min(1, dt * 8);
    }
    // Entre bolas.
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i];
        const c = balls[j];
        const gap = Math.hypot(c.x - a.x, c.y - a.y);
        const touch = a.r + c.r;
        if (gap >= touch || gap === 0) continue;
        const nx = (c.x - a.x) / gap;
        const ny = (c.y - a.y) / gap;
        const overlap = (touch - gap) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        c.x += nx * overlap; c.y += ny * overlap;
        const approach = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (approach < 0) {
          a.vx += nx * approach * 0.9; a.vy += ny * approach * 0.9;
          c.vx -= nx * approach * 0.9; c.vy -= ny * approach * 0.9;
        }
      }
    }
    if (phone.matches) {
      held = null;
      walkTo = null;
      keys.clear();
      Object.assign(buddy, { x: 0, y: 0, vx: 0, vy: 0, happy: 0 });
      lift = fall = jumping = 0;
      // Vuelve al centro aunque el rig haya caminado antes de achicar la ventana.
      offset = -pose.x * unit();
      for (const ball of balls) { ball.x = ball.homeX; ball.y = ball.homeY; ball.vx = 0; ball.vy = 0; }
    }
    hunt(dt);
    walk(dt);
  };

  /** Cuando nadie lo mueve y ya terminó de hablar, juega con las IA. Nunca las atrapa. */
  const hunt = (dt: number) => {
    chaseSteer = 0;
    if (phone.matches || still || keys.size || walkTo !== null || held || hovering || petted.feel > 0) {
      chase = null;
      pause = 2;
      plays = 2;
    } else if (hello > 0) {
      chase = null;
    } else if (!chase) {
      pause -= dt;
      if (pause > 0) {
        // Un respiro antes de la siguiente cosa.
      } else if (plays > 0) {
        notice();
      } else if (Math.abs(buddy.x) > 12) {
        chaseSteer = clamp(-buddy.x / 70, -0.8, 0.8);
      } else {
        greet();
        plays = Math.random() < 0.5 ? 2 : 3;
        pause = between(0.5, 1);
      }
    } else {
      const play = chase;
      play.time += dt;
      const gap = play.ball.x - middle - buddy.x;
      const next = (mode: Mode, length: number) => { play.mode = mode; play.time = 0; play.length = length; };
      const done = play.time > play.length;
      if (play.mode === 'notice' && done) {
        if (Math.random() < 0.7) next('excited', between(0.6, 0.9));
        else next('stalk', 2.4);
      } else if (play.mode === 'excited' && done) {
        next('stalk', 2.4);
      } else if (play.mode === 'stalk') {
        // Sin apuro: cuanto más cerca, más despacio.
        chaseSteer = clamp(gap / 90, -0.6, 0.6);
        if (Math.abs(gap) < size * 0.18 || done) next('crouch', between(0.45, 0.8));
      } else if (play.mode === 'crouch' && done) {
        jump();
        next('pounce', 0.9);
      } else if (play.mode === 'pounce') {
        chaseSteer = buddy.y > 0 ? clamp(gap / 80, -0.5, 0.5) : 0;
        if (done && buddy.y <= 0) next('miss', between(1, 1.6));
      } else if (play.mode === 'miss' && done) {
        chase = null;
        plays -= 1;
        pause = between(0.15, 0.6);
      }
    }
    const mode = chase?.mode;
    reach = toward(reach, mode === 'pounce' ? 1 : mode === 'crouch' ? 0.2 : 0, mode === 'pounce' ? 10 : 5, dt);
    excite = toward(excite, mode === 'excited' ? 1 : 0, 10, dt);
    crouch = toward(crouch, mode === 'crouch' ? 1 : 0, 9, dt);
    puzzled = toward(puzzled, mode === 'miss' ? 1 : 0, 6, dt);
  };

  /** Caminar, correr y saltar los resuelve el rig; aquí solo se le dice hacia dónde y se pasa a píxeles. */
  const walk = (dt: number) => {
    const s = unit();
    const bounds = [size * 0.4 - middle, width - size * 0.4 - middle];
    const dragged = held?.target === buddy && held.moved;
    let steer = Number(keys.has('right')) - Number(keys.has('left')) || chaseSteer;
    if (!steer && walkTo !== null) {
      const left = clamp(walkTo, bounds[0], bounds[1]) - buddy.x;
      if (Math.abs(left) < 8) walkTo = null;
      else steer = clamp(left / 40, -1, 1);
    }
    if (dragged || (buddy.x <= bounds[0] && steer < 0) || (buddy.x >= bounds[1] && steer > 0)) steer = 0;
    if (steer) hello = 0;
    // Al parar, un empujoncito hacia el frente para que vuelva a mirarte.
    const settle = !steer && Math.abs(pose.direction) > 0.08 ? 0.06 : 0;
    pose = rig.actualizar(still ? 0 : dt, {
      x: steer,
      z: steer ? Math.abs(steer) * 0.7 : settle,
      correr: keys.has('run'),
      saltar: jumping > 0 || keys.has('jump'),
      camara: 0,
    });
    jumping = Math.max(0, jumping - dt);
    const before = { x: buddy.x, y: buddy.y };
    if (dragged) {
      offset = buddy.x - pose.x * s;
      lift = Math.max(0, buddy.y - pose.jump * HOP * s);
      fall = 0;
    } else {
      if (lift > 0) {
        fall -= 12.9 * s * dt;
        lift = Math.max(0, lift + fall * dt);
      }
      const x = offset + pose.x * s;
      const inside = clamp(x, bounds[0], bounds[1]);
      offset += inside - x;
      buddy.x = inside;
      buddy.y = pose.jump * HOP * s + lift;
      buddy.vx = (buddy.x - before.x) / dt;
      buddy.vy = (buddy.y - before.y) / dt;
    }
    buddy.happy = Math.max(0, buddy.happy - dt);
  };

  // --- Choques ---
  /** Partes de Campito que empujan: salen de sus huesos, así chocan justo donde se ven. Radio en unidades. */
  const colliders = ([['Cuerpo', 0.98], ['ManoL', 0.2], ['ManoR', 0.2], ['PieL', 0.19], ['PieR', 0.19]] as const)
    .map(([name, radius]) => ({ bone: rig.huesos[name], radius, x: 0, y: 0, vx: 0, vy: 0, seen: false }));
  const where = new Vector3();
  let bump = 0;
  /** Choque elástico: la IA rebota según con qué velocidad y en qué dirección la golpeó. */
  const collide = (dt: number) => {
    campito.updateMatrixWorld(true);
    const s = unit();
    for (const part of colliders) {
      part.bone.getWorldPosition(where);
      part.vx = part.seen ? clamp((where.x - part.x) / dt, -1600, 1600) : 0;
      part.vy = part.seen ? clamp((where.y - part.y) / dt, -1600, 1600) : 0;
      part.x = where.x;
      part.y = where.y;
      part.seen = true;
      for (const ball of balls) {
        const dx = ball.x - part.x;
        const dy = ball.y - part.y;
        const gap = Math.hypot(dx, dy);
        const touch = part.radius * s + ball.r;
        if (gap >= touch || gap === 0) continue;
        const nx = dx / gap;
        const ny = dy / gap;
        ball.x = part.x + nx * touch;
        ball.y = part.y + ny * touch;
        const approach = (ball.vx - part.vx) * nx + (ball.vy - part.vy) * ny;
        if (approach >= 0) continue;
        ball.vx = clamp(ball.vx - 1.85 * approach * nx, -1800, 1800);
        ball.vy = clamp(ball.vy - 1.85 * approach * ny, -1800, 1800);
        // Mientras vuela por el golpe no la jala de vuelta a su sitio.
        ball.free = Math.max(ball.free, Math.min(1.8, 0.5 - approach / 500));
        bump = Math.min(1, bump - approach / 900);
        if (approach < -150) buddy.happy = 0.9;
      }
    }
    bump = toward(bump, 0, 7, dt);
  };

  let now = 0;
  /** La frase del turno: en el celular cambia sola; en la compu, con cada saludo. */
  const phrase = (seconds = now) => {
    now = seconds;
    return PHRASES[(phone.matches ? Math.floor(seconds / PHONE_TURN) : Math.max(turn, 0)) % PHRASES.length];
  };

  /**
   * El saludo, como lo hace una persona: el brazo sube con un pequeño rebote, se mece desde el codo,
   * la manito llega un poco después y al final baja a descansar.
   */
  const hi = (next: Pose, t: number) => {
    const rising = clamp(t / 0.55, 0, 1) - 1;
    const up = (1 + 2.7 * rising ** 3 + 1.7 * rising ** 2) * (1 - smooth(2.5, 3.2, t));
    const force = smooth(0.35, 0.75, t) * (1 - smooth(2.15, 2.6, t));
    const swing = (delay: number) => Math.sin((t - 0.4 - delay) * 8.4) * force;
    next.armL += 92 * up + swing(0) * 5;
    next.bendL += swing(0.05) * 22;
    next.handL += swing(0.17) * 24;
    next.tilt = -4 * up - swing(0.1) * 1.5;
    next.lean += 2.5 * up + swing(0.05);
  };

  /** Sobre lo que hace el rig se suman el saludo, las frases, la mirada y las ganas de agarrar. */
  const act = (seconds: number, happy: boolean) => {
    const next = { ...pose };
    const since = phone.matches ? seconds % PHONE_TURN : hello > 0 ? HELLO - hello : -1;
    if (!still && since >= 0 && petted.feel < 0.3) hi(next, since);
    const cheer = happy ? 1 : 0;
    next.armR += cheer * (55 + Math.sin(seconds * 11) * 14);
    // Al intentar agarrar, los dos brazos suben y las manitos se abren y cierran.
    const grab = Math.sin(seconds * 17);
    next.armL += (10 + grab * 4 - next.armL) * reach;
    next.armR += (96 + grab * 6 - next.armR) * reach;
    for (const side of ['L', 'R']) {
      next['bend' + side] += grab * 10 * reach;
      next['hand' + side] -= grab * 18 * reach;
    }
    if (lift > 0) { next.armL += 40; next.armR += 40; }
    if (chase) next.lean -= clamp((chase.ball.x - middle - buddy.x) / size, -1, 1) * 12 * reach;
    next.head += lookX * 14;
    next.turn += lookX * 6;
    next.nod -= lookY * 7;
    // Emocionado aletea y rebota; al agacharse se encoge; al fallar ladea la cabeza.
    const flutter = Math.sin(seconds * 15);
    next.armL += (38 + flutter * 14) * excite;
    next.armR += (30 + flutter * 14) * excite;
    next.squash += Math.abs(Math.sin(seconds * 11)) * 7 * excite - 13 * crouch - 9 * bump;
    next.bob += Math.abs(Math.sin(seconds * 11)) * 0.035 * excite;
    next.tilt = (next.tilt || 0) + 9 * puzzled;
    next.lean += 5 * puzzled;
    // Mueve la boca, sílaba por sílaba, mientras dura la frase (no tiene sonido).
    const said = since - (phone.matches ? 0.4 : 0.15);
    const talks = !still && !petted.feel && said > 0 && said < phrase().length * 0.065;
    const beat = said / 0.19;
    const open = talks ? Math.sin((beat % 1) * Math.PI) : 0;
    const round = Math.floor(beat) % 2 === 0;
    next.round = Math.max(round ? open * 100 : 0, puzzled * 70);
    next.smile = Math.max(next.smile, cheer * 80, excite * 100, round ? 0 : open * 90);
    enjoy(next, petted.feel, petted.side, seconds);
    rig.posar(next, true);
    for (const eye of [rig.huesos.OjoL, rig.huesos.OjoR]) {
      eye.position.x += lookX * 0.035;
      eye.position.y += lookY * 0.03;
    }
  };

  let lookX = 0;
  let lookY = 0;
  let greeted = false;
  const draw = (seconds: number, dt: number) => {
    petted = petting.update(dt);
    const touched = petted.feel > 0.4;
    if (touched && !wasPetted) { caress += 1; hello = 0; walkTo = null; }
    wasPetted = touched;
    move(dt);
    const happy = hovering || buddy.happy > 0;
    // El primer saludo (sin sonido) antes de ponerse a perseguirlas.
    if (!greeted && !still && seconds > 0) { greeted = true; greet(); }
    hello = Math.max(0, hello - dt);
    if (hovering && !phone.matches) jump();

    const s = unit();
    campito.position.set(middle + buddy.x, ground + buddy.y, 0);
    campito.scale.setScalar(s);
    campito.rotation.z = held?.target === buddy ? clamp(-buddy.vx / 2500, -0.35, 0.35) : 0;
    // El rig camina en su propio mundo; la posición en pantalla ya la pone el grupo.
    // También se descuenta el salto: la altura en pantalla es solo buddy.y, la misma que usan el globito y el dedo.
    model.position.set(-pose.x, -pose.jump, -pose.z);

    // Solo levanta la vista por una IA que le interesa, lanzas o sostienes. Cuando habla, te mira a ti.
    // Al fijarse en una, a ratos mira otra y vuelve.
    const glance = chase && (chase.mode === 'notice' || chase.mode === 'miss') && chase.time > chase.length * 0.4 && chase.time < chase.length * 0.72;
    const watched = phone.matches || hello > 0 ? null
      : (held && 'homeX' in held.target ? held.target : null) ?? (chase ? (glance ? chase.other : chase.ball) : null)
      ?? balls.find((ball) => ball.free > 0.6) ?? null;
    const eyeline = body();
    lookX = toward(lookX, watched ? clamp((watched.x - eyeline.x) / (width * 0.3), -1, 1) : 0, 9, dt);
    lookY = toward(lookY, watched ? clamp((watched.y - eyeline.y) / (height * 0.4), -1, 1) : 0, 9, dt);
    act(seconds, happy);
    if (!phone.matches) collide(dt);

    for (const ball of balls) {
      ball.group.visible = ball.halo.visible = ball.name.visible = !phone.matches;
      const bob = still ? 0 : Math.sin(seconds * 1.7 + ball.index * 2) * 5;
      const on = chase ? ball === chase.ball : ball.index === lit;
      const y = ball.y + bob + (on ? 5 : 0);
      ball.group.position.set(ball.x, y, 500);
      ball.group.scale.setScalar(ball.r);
      ball.group.rotation.set(still ? 0 : Math.sin(seconds * 1.3 + ball.index) * 0.14, ball.spin * 0.6, -ball.spin);
      ball.halo.position.set(ball.x, y, -200);
      ball.halo.scale.setScalar(ball.r * (on ? 4.2 : 2.9));
      ball.halo.material.opacity = on ? 0.95 : 0.22;
      ball.name.position.set(ball.x, y - ball.r - 22, 500);
      ball.name.scale.set(116, 29, 1);
    }
    shadow.style.translate = `${buddy.x}px 0`;
    // El globito va sobre su cabeza y lo acompaña.
    const wave = seconds % PHONE_TURN;
    const words = touched ? PETTED[caress % PETTED.length] : phrase(seconds);
    if (say.textContent !== words) say.textContent = words;
    const half = say.offsetWidth / 2 + 8;
    say.style.left = `${clamp(middle + buddy.x, half, width - half)}px`;
    say.style.bottom = `${Math.min(ground + buddy.y + size * 0.84, height - say.offsetHeight - 8)}px`;
    say.classList.toggle('on', touched || (phone.matches && !still ? wave > 0.3 && wave < 4.8 : hello > 0));
    hearts(dt, still ? 0 : petted.feel, middle + buddy.x, height - ground - buddy.y - size * 0.7, size * 0.7);
    shadow.style.scale = String(Math.max(0.4, 1 - buddy.y / size));
    renderer.render(scene, camera);
  };

  canvas.className = 'lg-scene';
  panel.append(canvas);
  layout(true);
  panel.dataset.ready = '';
  box.querySelector('img')?.remove();
  new ResizeObserver(() => layout()).observe(panel);
  let before = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.033, Math.max(0.001, (now - before) / 1000));
    before = now;
    draw(now / 1000, dt);
  });

  return {
    /** Enciende una de las IA. */
    light: (index: number) => { lit = index; },
    happy: (value: boolean) => { hovering = value; },
  };
}
