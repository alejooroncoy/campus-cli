// Campito v2 · Three.js. +Y arriba, +Z al frente, un metro por unidad.
// Usa crearCampito(gltf.scene) una vez por instancia. No requiere AnimationMixer.
const rad = Math.PI / 180;
const { sin, cos, hypot, abs, min, max, sqrt, PI } = Math;
const lados = ['R', 'L'];
const limitar = (x, a, b) => max(a, min(b, x));
const suave = (t) => ((t = limitar(t, 0, 1)), t * t * (3 - 2 * t));
const positivo = (x, w) => (x <= -w ? 0 : x >= w ? x : (x + w) ** 2 / (4 * w));
const envolver = (a) => Math.atan2(sin(a), cos(a));
const acercar = (x, y, k, t) => y + (x - y) * Math.exp(-k * t);
const signo = (s) => (s === 'R' ? -1 : 1);

// Distancia implícita al cuerpo de v2. Las coordenadas están en el espacio
// de la malla en reposo. La rotación del torso no deforma esta superficie.
function superficie({ x, y, z }) {
  const t = (274 * y - 309) / 269,
    ancho = 1 - 0.089 * t + 0.026 * t * t;
  return sqrt((x * x + ((z * 274) / 248) ** 2) / (ancho * ancho) + t * t) - 1;
}

export function crearCampito(modelo) {
  const b = {},
    m = {};
  modelo.traverse((o) => {
    if (o.isBone) b[o.name] = o;
    if (o.isSkinnedMesh) {
      m[o.name] = o;
      o.frustumCulled = false;
    }
  });
  if (!b.Elasticidad || !m.Piel || !m.Brillos) throw Error('Carga campito-v2-rig.glb con GLTFLoader.');
  const inicio = Object.values(b).map((o) => [o, o.position.clone()]);
  const matriz = () => modelo.matrix.clone().identity();
  const vec = () => modelo.position.clone().setScalar(0);
  const v = vec(),
    q = vec(),
    tmp = vec(),
    despl = vec(),
    torso = matriz(),
    local = matriz(),
    inversa = matriz();
  const { skeleton, geometry } = m.Piel;
  const { position: pos, skinIndex: ids, skinWeight: pesos } = geometry.attributes;
  const bind = (o) => skeleton.boneInverses[skeleton.bones.indexOf(o)];
  const brazos = {},
    pies = {};
  for (const s of lados) {
    const cadena = ['Brazo', 'Antebrazo', 'Mano'].map((n) => b[n + s]);
    const idx = cadena.map((o) => skeleton.bones.indexOf(o));
    const pie = b['Pie' + s],
      punta = b['Punta' + s];
    const ip = skeleton.bones.indexOf(pie),
      it = skeleton.bones.indexOf(punta);
    const muestras = [],
      suela = [];
    let n = 0,
      minY = Infinity,
      base;
    for (let i = 0; i < pos.count; i++) {
      const hueso = ids.getX(i);
      if (idx.includes(hueso) && n++ % 11 === 0) {
        const w = [0, 0, 0];
        for (let j = 0; j < 4; j++) {
          const k = idx.indexOf(ids.getComponent(i, j));
          if (k >= 0) w[k] += pesos.getComponent(i, j);
        }
        muestras.push({ p: vec().fromBufferAttribute(pos, i), w });
      } else if (hueso === ip || hueso === it) {
        const p = vec().fromBufferAttribute(pos, i).sub(pie.position);
        if (p.y < minY) {
          minY = p.y;
          base = p.clone();
        }
        if (p.y < -0.045) {
          let w = 0;
          for (let j = 0; j < 4; j++) if (ids.getComponent(i, j) === it) w += pesos.getComponent(i, j);
          suela.push({ y: p.y, z: p.z, w });
        }
      }
    }
    brazos[s] = { cadena, muestras, matrices: cadena.map(matriz) };
    pies[s] = { pie, punta, base, suela, origen: pie.position.clone() };
  }
  // Calcula el punto más bajo después de flexionar tobillo y punta.
  function fondo(f) {
    const a = f.pie.rotation.x,
      t = f.punta.rotation.x;
    if (a === 0 && t === 0) return f.base.y;
    const c = cos(a),
      h = sin(a),
      dc = cos(a + t) - c,
      dh = sin(a + t) - h;
    let y = Infinity;
    for (const u of f.suela)
      y = min(y, c * u.y - h * u.z + u.w * (dc * u.y - dh * (u.z - f.punta.position.z)));
    return y;
  }
  const distancia = (p) => superficie(q.copy(p).applyMatrix4(local));
  // Mantén una unión parcial. Al levantar un pie, adelanta su punta en
  // un arco. Cuando el paso excede el alcance, vuelve hacia la cadera.
  function ajustarPie(f, s) {
    const p = f.pie.position;
    const d = distancia(p);
    const profundo = positivo(-0.046 - d, 0.018);
    const lejos = positivo(d - 0.112, 0.012);
    if (profundo + lejos < 1e-7) return;
    const nivel = d + profundo - lejos;
    if (profundo > 0) {
      const h = max(0, p.y - f.origen.y);
      p.y -= min(h * 0.45, profundo * 0.45);
      v.set(signo(s) * 0.67, 0, 0.74);
    } else {
      v.set(-p.x, 0, -p.z).normalize();
    }
    // La raíz horizontal se obtiene por bisección sobre la superficie real.
    const sentido = profundo > 0 ? 1 : -1;
    let lo = 0,
      hi = profundo > 0 ? 0.42 : min(0.27, hypot(p.x, p.z) * 0.65);
    for (let i = 0; i < 15; i++) {
      const mid = (lo + hi) / 2;
      if ((distancia(tmp.copy(p).addScaledVector(v, mid)) - nivel) * sentido < 0) lo = mid;
      else hi = mid;
    }
    p.addScaledVector(v, hi);
  }
  function ajustarBrazo(s, compensar = true) {
    const { cadena, muestras, matrices } = brazos[s];
    const pie = pies[s].pie;
    // Los tres tramos se evalúan antes de aplicar la escala de elasticidad.
    for (let i = 0; i < 3; i++) {
      cadena[i].updateMatrix();
      matrices[i].multiplyMatrices(i ? matrices[i - 1] : torso, cadena[i].matrix);
    }
    for (let i = 0; i < 3; i++) matrices[i].multiply(bind(cadena[i]));
    let bajo = Infinity,
      fuera = -Infinity,
      separar = -Infinity;
    for (const { p, w } of muestras) {
      v.setScalar(0);
      for (let j = 0; j < 3; j++)
        if (w[j]) v.addScaledVector(tmp.copy(p).applyMatrix4(matrices[j]), w[j]);
      bajo = min(bajo, v.y);
      if (w[2] > 0.1) fuera = max(fuera, distancia(v));
      if (v.y < pie.position.y + 0.205) {
        const y = (v.y - pie.position.y) / 0.18,
          z = (v.z - pie.position.z) / 0.281;
        if (y * y + z * z < 1)
          separar = max(separar, 0.233 * sqrt(1 - y * y - z * z) - signo(s) * (v.x - pie.position.x));
      }
    }
    const elevar = positivo(0.021 - bajo, 0.018);
    const abrir = max(positivo(0.278 - fuera, 0.027) * 1.14, positivo(separar, 0.024));
    if (compensar && abrir > 0.02) {
      // El hombro gira primero. Así la raíz del brazo sigue dentro del cuerpo
      // incluso cuando se flexionan la muñeca y el codo en el mismo sentido.
      const angulo = cadena[0].rotation.z * signo(s);
      const giro = Math.tanh(((s === 'R' ? 41 : -46) * rad - angulo) * 3.5);
      cadena[0].rotation.z += signo(s) * giro * min(0.44, (abrir - 0.02) * 2.1);
      return ajustarBrazo(s, false);
    }
    if (abrir + elevar > 0) {
      // Traslada el hombro completo, sin estirar la malla de la mano.
      despl.set(signo(s) * min(0.16, abrir), elevar, 0).applyMatrix3(normal);
      cadena[0].position.add(despl);
    }
  }
  const normal = m.Piel.normalMatrix.clone();
  function posar(p = {}, juego = false) {
    for (const [o, origen] of inicio) {
      o.position.copy(origen);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
    }
    b.Raiz.position.set(p.x || 0, 0, p.z || 0);
    b.Raiz.rotation.y = p.direction || 0;
    b.Salto.position.y = p.jump || 0;
    b.Giro.rotation.z = (p.roll || 0) * rad;
    const k = 1 + (p.squash || 0) * 0.01;
    b.Elasticidad.scale.set(1 / sqrt(k), k, 1 / sqrt(k));
    b.Cuerpo.position.x += p.sway || 0;
    b.Cuerpo.position.y += p.bob || 0;
    b.Cuerpo.rotation.set((p.pitch || 0) * rad, (p.turn || 0) * rad, (p.lean || 0) * rad, 'YXZ');
    b.Cadera.rotation.z = (p.hip || 0) * rad;
    b.Pecho.rotation.y = (p.chest || 0) * rad;
    b.Cabeza.rotation.set((p.nod || 0) * rad, (p.head || 0) * rad, 0, 'YXZ');
    b.Rostro.rotation.z = (p.tilt || 0) * rad;
    torso.identity();
    for (const o of [b.Cuerpo, b.Cadera, b.Pecho]) {
      o.updateMatrix();
      torso.multiply(o.matrix);
    }
    normal.setFromMatrix4(inversa.copy(torso).invert());
    b.Cabeza.updateMatrix();
    local.multiplyMatrices(torso, b.Cabeza.matrix).multiply(bind(b.Cabeza)).invert();
    for (const s of lados) {
      const sig = signo(s),
        f = pies[s],
        h = (p['foot' + s] || 0) * 0.01;
      const { pie, punta } = f;
      pie.rotation.set(rad * (p['ankle' + s] ?? -h * 78), p['yaw' + s] || 0, 0, 'YXZ');
      punta.rotation.x = rad * (p['toe' + s] || 0);
      if (juego && p['sole' + s]) {
        // El anclaje está en el mundo. Deshacer rotación, escala y pivote
        // conserva el mismo vértice de la planta durante todo el apoyo.
        const a = p['sole' + s],
          dx = a.x - p.x,
          dz = a.z - p.z;
        const dir = p.direction;
        v.copy(f.base).applyQuaternion(pie.quaternion);
        pie.position.x = (dx * cos(dir) - dz * sin(dir)) * sqrt(k) - v.x;
        pie.position.z = (dx * sin(dir) + dz * cos(dir)) * sqrt(k) - v.z;
      } else {
        pie.position.z += ((p['step' + s] || 0) + (juego ? 0 : h * 85)) * 0.01;
      }
      if (h || pie.rotation.x || punta.rotation.x) pie.position.y = h - fondo(f);
      if (!juego || (p.jump || 0) > 0) ajustarPie(f, s);
      b['Brazo' + s].rotation.set(
        (p['swing' + s] || 0) * rad,
        0,
        sig * (p['arm' + s] || 0) * rad,
        'XYZ',
      );
      b['Antebrazo' + s].rotation.z = sig * (p['bend' + s] || 0) * rad;
      b['Mano' + s].rotation.z = sig * (p['hand' + s] || 0) * rad;
      ajustarBrazo(s);
      const blink = limitar((p['eye' + s] || 0) * 0.01, 0, 1),
        id = s === 'R' ? 0 : 1;
      m.Ojos.morphTargetInfluences[id] = m.Brillos.morphTargetInfluences[id] = blink;
    }
    const a = (p.smile || 0) * 0.01,
      o = (p.round || 0) * 0.01;
    m.Sonrisa.morphTargetInfluences[0] = o / max(1, a + o);
    m.Sonrisa.morphTargetInfluences[1] = a / max(1, a + o);
    modelo.updateMatrixWorld(true);
    return p;
  }
  return { posar, huesos: b, mallas: m, ...locomocion(posar, pies) };
}

// Cada paso guarda la planta de apoyo en coordenadas del mundo. Solo el pie
// que está en el aire interpola su destino. El torso puede girar entre ambos.
function locomocion(posar, pies) {
  let g;
  const opuesto = (s) => (s === 'R' ? 'L' : 'R');
  function ancla(s, x, z, dir, paso = 0, lateral = 0) {
    const f = pies[s],
      a = f.origen.x + f.base.x + signo(s) * lateral,
      b = f.origen.z + f.base.z + paso;
    return { x: x + a * cos(dir) + b * sin(dir), z: z - a * sin(dir) + b * cos(dir), dir };
  }
  function interpolar(a, b, t) {
    return {
      x: a.x + t * (b.x - a.x),
      z: a.z + t * (b.z - a.z),
      dir: a.dir + t * envolver(b.dir - a.dir),
    };
  }
  const dist = (a, b) => hypot(a.x - b.x, a.z - b.z);
  function reiniciar() {
    g = {
      x: 0,
      z: 0,
      y: 0,
      vx: 0,
      vz: 0,
      v: 0,
      dir: 0,
      omega: 0,
      squash: 0,
      tasa: 0,
      aire: 0,
      carga: 0,
      pulsado: false,
      tiempo: 0,
      pie: { L: ancla('L', 0, 0, 0), R: ancla('R', 0, 0, 0) },
      paso: null,
      siguiente: 'R',
      altura: { L: 0, R: 0 },
      tobillo: { L: 0, R: 0 },
      punta: { L: 0, R: 0 },
      brinco: null,
      balance: 0,
      rebote: 0,
      brazos: 0,
      eco: 0,
      vel: 0,
      giro: 0,
      mirada: 0,
      parpadeo: 2.35,
    };
    return componer();
  }
  // Dos cambios de dirección en el mismo paso pueden dejar el destino
  // anterior al otro lado del apoyo. Solo se corrige la planta que se mueve.
  function trayectoria(s, planta) {
    const fijo = g.pie[opuesto(s)],
      sig = signo(s),
      c = cos(g.dir),
      h = sin(g.dir);
    const u = ((fijo.x - g.x) * c - (fijo.z - g.z) * h) * sig;
    const w = (fijo.x - g.x) * h + (fijo.z - g.z) * c;
    let x = ((planta.x - g.x) * c - (planta.z - g.z) * h) * sig;
    let z = (planta.x - g.x) * h + (planta.z - g.z) * c;
    const radio = hypot(x, z),
      limite = positivo(radio - 0.557, 0.04) / max(0.001, radio);
    x *= 1 - limite;
    z *= 1 - limite;
    const dz = z - w;
    const ancho = sqrt(max(0, 0.59 * 0.59 - dz * dz));
    const correccion = positivo(ancho - x + u, 0.045);
    if (correccion > 0 && abs(dz) < 0.59) {
      // Reparte la separación entre avance y apertura cuando el apoyo se ha
      // quedado cerca del centro al invertir el sentido del giro.
      const necesidad = positivo(x + correccion - 0.475, 0.04);
      z -= min(necesidad * 1.5, 0.29) * suave((w - z + 0.08) / 0.2);
      x += positivo(sqrt(max(0, 0.59 * 0.59 - (z - w) ** 2)) - x + u, 0.045);
    }
    planta.x = g.x + x * sig * c + z * h;
    planta.z = g.z - x * sig * h + z * c;
  }
  function avanzar(h, ax, az, correr, pulsado, camara) {
    g.tiempo += h;
    const mag = hypot(ax, az),
      pedido = limitar(mag, 0, 1) * (correr ? 2.86 : 1.5);
    const rumbo = mag > 1e-5 ? Math.atan2(ax, az) : g.dir;
    const error = envolver(rumbo - g.dir);
    const cambio = suave((abs(error) - 0.14) / 1.02);
    if (pulsado && !g.pulsado && !g.y && !g.carga) g.carga = 0.105;
    g.pulsado = pulsado;
    const aire = g.y > 0;
    const omega = limitar(error * 12, -6.55, 6.55);
    g.omega = acercar(g.omega, omega, aire ? 16 : 23, h);
    if (!mag && abs(g.omega) < 0.01) g.omega = 0;
    const giro = g.omega * h;
    g.dir += mag && giro * error >= 0 && abs(giro) > abs(error) ? error : giro;
    const vel = pedido * (aire ? 1 : 1 - 0.92 * cambio);
    const vx = mag ? (vel * ax) / mag : 0,
      vz = mag ? (vel * az) / mag : 0;
    const k = aire ? 5.8 : 16 + 11 * cambio;
    g.vx = acercar(g.vx, vx, k, h);
    g.vz = acercar(g.vz, vz, k, h);
    g.x += g.vx * h;
    g.z += g.vz * h;
    const rapidez = hypot(g.vx, g.vz);
    const pivote = max(cambio, suave((abs(g.omega) - 1.3) / 4.4));
    const ritmo = limitar(rapidez / 1.5, 0, 1);
    const duracion =
      (0.264 - 0.086 * limitar((rapidez - 1.5) / 1.36, 0, 1)) * (1 - pivote) + 0.117 * pivote;
    const pausa = !mag && rapidez < 0.025 && abs(g.omega) < 0.07;
    if (g.carga > 0) {
      g.carga = max(0, g.carga - h);
      if (!g.carga) {
        g.v = 5.45;
        g.tasa = 2.65;
        g.brinco = {};
        for (const s of lados) {
          const f = g.pie[s],
            dx = f.x - g.x,
            dz = f.z - g.z;
          g.brinco[s] = {
            x: dx * cos(g.dir) - dz * sin(g.dir),
            z: dx * sin(g.dir) + dz * cos(g.dir),
            dir: envolver(f.dir - g.dir),
            altura: g.altura[s],
            tobillo: g.tobillo[s],
            punta: g.punta[s],
          };
        }
        g.paso = null;
      }
    }
    if (g.y > 0 || g.v > 0) {
      g.v -= 12.9 * h;
      if (g.v < 0 && pulsado) g.v = max(-1.72, g.v);
      g.y = max(0, g.y + g.v * h);
      const impulso = g.v > 0 ? suave(g.y / 0.62) : 1;
      const bajar = g.v < 0 ? suave(1 - g.y / 0.59) : 0;
      for (const s of lados) {
        const r = s === 'R',
          f = g.brinco[s],
          a = g.dir;
        const de = {
          x: g.x + f.x * cos(a) + f.z * sin(a),
          z: g.z + f.z * cos(a) - f.x * sin(a),
          dir: a + f.dir,
        };
        const arriba = ancla(s, g.x, g.z, a, r ? 0.167 : -0.066, 0.026);
        const apoyo = ancla(s, g.x, g.z, a, (r ? 0.086 : -0.066) * rapidez);
        g.pie[s] = interpolar(interpolar(de, arriba, impulso), apoyo, bajar);
        g.altura[s] = (f.altura * (1 - impulso) + (r ? 0.055 : 0.105) * impulso) * (1 - bajar);
        g.tobillo[s] = (f.tobillo * (1 - impulso) + (r ? -16 : 13) * impulso) * (1 - bajar);
        g.punta[s] = (f.punta * (1 - impulso) + 5 * impulso) * (1 - bajar);
      }
      if (!g.y) {
        g.tasa = max(-3.9, g.v * 0.87);
        g.v = 0;
        g.siguiente = 'L';
        g.brinco = null;
      }
    } else {
      const destino = (s, t) => {
        const pred = t + 0.48 * duracion;
        // Anticipa dónde estará el centro de masa a mitad del próximo apoyo.
        const dir = g.dir + limitar(envolver(rumbo - g.dir), -6.55 * pred, 6.55 * pred);
        const integral = (1 - Math.exp(-k * pred)) / k;
        return ancla(
          s,
          g.x + vx * pred + (g.vx - vx) * integral,
          g.z + vz * pred + (g.vz - vz) * integral,
          dir,
        );
      };
      if (!g.paso) {
        let s = g.siguiente;
        if (pausa) {
          const err = (u) =>
            dist(g.pie[u], ancla(u, g.x, g.z, g.dir)) + 0.1 * abs(envolver(g.pie[u].dir - g.dir));
          if (err(opuesto(s)) > err(s)) s = opuesto(s);
          if (err(s) < 0.005) s = null;
        }
        if (s) {
          const dt = pausa ? 0.147 : duracion;
          const objetivo = destino(s, dt);
          g.paso = { s, t: 0, dt, de: g.pie[s], objetivo, alto: pausa ? 0.047 : 0.118 };
        }
      }
      const f = g.paso;
      if (f) {
        const s = f.s;
        // Acorta el paso al frenar para que el apoyo nunca se arrastre.
        if (!pausa && f.dt > duracion) f.dt = acercar(f.dt, duracion, 24, h);
        f.t = min(1, f.t + h / f.dt);
        const t = f.t,
          arco = sin(PI * t) ** 2;
        const futuro = destino(s, (1 - t) * f.dt);
        const mezcla = (1 - Math.exp(-h * 32)) * (1 - suave((t - 0.55) / 0.39));
        f.objetivo = interpolar(f.objetivo, futuro, mezcla);
        const amplitud = suave(dist(f.de, f.objetivo) / 0.37);
        const planta = interpolar(f.de, f.objetivo, suave(t));
        const lado = signo(s) * arco * amplitud * 0.043;
        planta.x += lado * cos(g.dir);
        planta.z -= lado * sin(g.dir);
        trayectoria(s, planta);
        g.pie[s] = planta;
        g.altura[s] = arco * f.alto * amplitud;
        g.tobillo[s] = arco * (1 - 2 * t) * 32 * amplitud;
        g.punta[s] = -arco * 8 * amplitud;
        if (t === 1) {
          g.altura[s] = g.tobillo[s] = g.punta[s] = 0;
          g.siguiente = opuesto(s);
          g.paso = null;
        }
      }
    }
    // El peso cae sobre el lado de apoyo. El codo y la mano van un poco
    // detrás del hombro. El resorte se integra en pasos cortos estables.
    const lado = (g.altura.R - g.altura.L) / 0.118;
    const fase = (g.altura.R + g.altura.L) / 0.118;
    const avance = (s) => (g.pie[s].x - g.x) * sin(g.dir) + (g.pie[s].z - g.z) * cos(g.dir);
    g.aire = acercar(g.aire, g.y > 0 ? 1 : 0, 19, h);
    const suelo = 1 - g.aire;
    g.balance = acercar(g.balance, lado * suelo, 32, h);
    g.rebote = acercar(g.rebote, fase * suelo, 35, h);
    g.brazos = acercar(g.brazos, limitar((avance('L') - avance('R')) / 0.39, -1, 1) * suelo, 24, h);
    g.eco = acercar(g.eco, g.brazos, 17, h);
    g.giro = acercar(g.giro, g.omega / 6.55, 16, h);
    // Una discreta orientación hacia la cámara mantiene legibles los perfiles.
    const vista = camara == null ? 0 : sin(g.dir - camara);
    g.mirada = acercar(g.mirada, vista, 9, h);
    g.vel = acercar(g.vel, rapidez, 13, h);
    const meta = g.carga ? -0.169 : limitar(g.v * 0.015, -0.018, 0.085) + 0.017 * g.rebote * ritmo;
    g.tasa += ((meta - g.squash) * 385 - 22 * g.tasa) * h;
    g.squash = limitar(g.squash + h * g.tasa, -0.19, 0.16);
  }
  function componer() {
    const a = g.aire,
      b = g.balance,
      r = g.rebote,
      s = g.brazos,
      e = g.eco,
      t = g.giro;
    const respiracion = sin(g.tiempo * 2.55) * (1 - min(1, g.vel)) * (1 - a);
    if (g.tiempo > g.parpadeo + 0.23) g.parpadeo += 3.13 + 0.51 * sin(3.8 * g.tiempo);
    const u = g.tiempo - g.parpadeo;
    const ojo = 100 * (u < 0.087 ? suave(u / 0.087) : 1 - suave((u - 0.087) / 0.136));
    const p = {
      x: g.x,
      z: g.z,
      direction: g.dir,
      jump: g.y,
      squash: g.squash * 100,
      lean: -4.1 * b - 2.4 * t,
      sway: 0.074 * b,
      bob: 0.036 * r + 0.005 * respiracion,
      hip: 1.3 * b,
      turn: 6 * t - 11 * g.mirada,
      chest: -4.2 * s,
      head: 2 * s + 8 * t - 11 * g.mirada,
      pitch: g.vel * 2.12,
      nod: -g.v * 0.84 + 0.55 * respiracion,
      smile: a * 55,
      eyeL: ojo,
      eyeR: ojo,
      armL: -96 + 48 * a + 5 * r + respiracion,
      armR: -3 + 46 * a + 5 * r + respiracion,
      swingL: 30 * s,
      swingR: -30 * s,
      bendR: 4.5 * b - 3 * e,
      bendL: -4.5 * b + 3 * e,
      handL: 5 * e,
      handR: -5 * e,
    };
    for (const s of lados) {
      p['sole' + s] = g.pie[s];
      p['yaw' + s] = envolver(g.pie[s].dir - g.dir);
      p['foot' + s] = g.altura[s] * 100;
      p['ankle' + s] = g.tobillo[s];
      p['toe' + s] = g.punta[s];
    }
    return posar(p, true);
  }
  // dt en segundos. x y z son ejes del mundo entre -1 y 1. Mantener saltar
  // activa la caída lenta. Soltar y pulsar de nuevo permite un nuevo salto.
  function actualizar(dt, { x = 0, z = 0, correr = false, saltar = false, camara = null } = {}) {
    if (!g) reiniciar();
    dt = limitar(dt, 0, 0.1);
    const n = Math.ceil(dt * 120);
    for (let i = 0; i < n; i++) avanzar(dt / n, x, z, correr, saltar, camara);
    return componer();
  }
  return { actualizar, reiniciar };
}
