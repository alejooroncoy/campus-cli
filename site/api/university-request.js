import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { validateUniversityRequest } from '../src/lib/university-request.mjs';
import { deliverWaitlistEmail as deliver } from '../src/lib/ucal-waitlist.mjs';

function reply(status) {
  return Response.json({ ok: status === 200 }, { status, headers: {
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...(status === 405 ? { allow: 'POST' } : {}),
  } });
}

// Límite por instancia, además de la deduplicación de envíos idénticos en Resend.
const windows = new Map();
function allow(ip) {
  const now = Date.now();
  const current = windows.get(ip);
  if (current && current.until > now) return ++current.count <= 5;
  for (const [key, entry] of windows) if (entry.until <= now) windows.delete(key);
  if (windows.size >= 4096) return false;
  windows.set(ip, { count: 1, until: now + 600_000 });
  return true;
}

async function readInput(request) {
  if (!request.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function handleUniversityRequest(request, { env = process.env, send = deliver } = {}) {
  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return reply(415);
  const input = await readInput(request).catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.website !== '') return reply(400);
  const { data } = validateUniversityRequest(input);
  if (!data) return reply(400);
  const ip = request.headers.get('x-vercel-forwarded-for')?.trim();
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey || !ip || !isIP(ip)) return reply(503);
  if (!allow(ip)) return reply(429);

  const text = [
    'Solicitud para coordinar una prueba de Campus por WhatsApp',
    'Origen: ' + (input.source === 'todostudents' ? 'TodoStudents' : 'Campus'),
    '',
    'Universidad: ' + data.university,
    'País: ' + data.country,
    'Plataforma: ' + (data.otherPlatform || data.platform),
    'Aula virtual: ' + (data.portal || 'Sin enlace'),
    '',
    'Estudiante: ' + data.student,
    'WhatsApp: ' + data.phone,
    'Autorizó el contacto por WhatsApp para coordinar la prueba.',
  ].join('\n');
  const digest = createHmac('sha256', apiKey).update('university-request:').update(text).digest('hex');
  try {
    await send({
      from: 'Campus <info@campuscli.com>', to: ['info@campuscli.com'],
      subject: 'Solicitud de universidad desde Campus', text,
    }, 'university-request/' + digest, { apiKey });
    return reply(200);
  } catch {
    return reply(503);
  }
}

export default { fetch: request => handleUniversityRequest(request) };
