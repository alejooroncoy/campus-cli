import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { build } from 'esbuild';

// Prueba el controlador con controles de formulario mínimos y transporte aislado.
// No abre un navegador ni toca cuentas o preferencias reales.
const { outputFiles } = await build({ entryPoints: [new URL('../src/scripts/verano-interest.ts', import.meta.url).pathname], bundle: true, format: 'cjs', platform: 'node', write: false });
const version = '2026-12-02';
const tick = () => new Promise(resolve => setImmediate(resolve));
const response = (status, consent = false) => ({ status, ok: status === 200, json: async () => ({ consent, version }) });
function fixture({ authenticated = true, stored } = {}) {
  class Control extends EventTarget { checked = false; hidden = false; textContent = ''; }
  const controls = [new Control(), new Control()], statuses = [new Control()], retries = [new Control()];
  const storage = new Map(stored ? [['campus-verano-2027-contacto', JSON.stringify(stored)]] : []);
  const writes = [], pending = [], sessions = [];
  const module = { exports: {} };
  vm.runInNewContext(outputFiles[0].text, {
    module, exports: module.exports, AbortSignal: { timeout: () => undefined },
    document: { querySelectorAll: selector => selector === '[data-plus-consent]' ? controls : selector === '[data-plus-status]' ? statuses : retries },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    fetch: async (_, options = {}) => {
      if (options.method !== 'POST') return response(authenticated ? 200 : 401);
      writes.push(JSON.parse(options.body));
      return new Promise(resolve => pending.push(resolve));
    },
  });
  const controller = module.exports.initSummerInterest(Boolean(stored), value => sessions.push(value));
  const choose = value => { controls[0].checked = value; controls[0].dispatchEvent(new Event('change')); };
  return { controller, choose, controls, statuses, retries, writes, pending, storage };
}

test('el contacto es opcional, sobrevive al login y confirma solo después de persistir', async () => {
  const guest = fixture({ authenticated: false });
  await guest.controller.ready;
  assert.ok(guest.controls.every(control => !control.checked));
  await guest.controller.save();
  assert.equal(guest.writes.length, 0, 'crear cuenta o guardar sin marcar no inscribe');
  guest.choose(true); await tick();
  assert.equal(guest.writes.length, 0, 'sin sesión todavía no persiste');
  guest.controller.beforeLogin();
  const stored = JSON.parse(guest.storage.get('campus-verano-2027-contacto'));
  assert.equal(stored.consent, true);

  const resumed = fixture({ stored });
  await resumed.controller.ready;
  assert.ok(resumed.controls.every(control => control.checked));
  const saving = resumed.controller.save(); await tick();
  assert.deepEqual(resumed.writes, [{ consent: true, version }]);
  assert.ok(!resumed.statuses[0].textContent.includes('Guardamos tu autorización'));
  resumed.pending.shift()(response(200, true)); await saving;
  assert.match(resumed.statuses[0].textContent, /Guardamos tu autorización/);
  assert.equal(resumed.storage.size, 0);
});

test('un fallo permite reintentar y los cambios rápidos conservan la última elección', async () => {
  const state = fixture(); await state.controller.ready;
  state.choose(true); await tick();
  state.pending.shift()(response(503)); await tick();
  assert.equal(state.retries[0].hidden, false);
  assert.match(state.statuses[0].textContent, /No pudimos guardar/);
  const retry = state.controller.save(); await tick();
  state.pending.shift()(response(200, true)); await retry;
  assert.equal(state.retries[0].hidden, true);

  state.choose(false); await tick();
  state.choose(true); state.choose(false); await tick();
  assert.equal(state.pending.length, 1, 'no compite con la escritura anterior');
  state.pending.shift()(response(200, false)); await tick();
  assert.equal(state.pending.length, 1, 'confirma la elección más reciente después de la anterior');
  state.pending.shift()(response(200, false)); await tick();
  assert.ok(state.controls.every(control => !control.checked));
  assert.match(state.statuses[0].textContent, /No te contactaremos/);
  assert.equal(state.writes.at(-1).consent, false);
});
