import { isIP } from 'node:net';
import postgres from 'postgres';
import { waitlistKey, waitlistHash, normalizeWaitlistEmail, encryptWaitlistEmail } from '../src/lib/ucal-waitlist.mjs';

const platforms = new Set(['meet', 'teams', 'zoom', 'class', 'other']);
const access = new Set(['browser', 'desktop', 'mobile']);
const sources = new Set(['web', 'meet', 'teams']);
const validText = (value, limit) => typeof value === 'string' && value.length <= limit &&
  /[\p{L}\p{N}]/u.test(value) && !/[\p{Cc}\p{Cf}<>@]|https?:\/\//iu.test(value);

async function readInput(request) {
  if (!request.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!data || data.website !== '' || data.consent !== 'campito-platforms-v1' ||
      !Array.isArray(data.platforms) || !data.platforms.length || data.platforms.length > platforms.size ||
      !data.platforms.every(value => platforms.has(value)) || !access.has(data.access) ||
      !sources.has(data.source) || !validText(data.school, 120)) return null;
  const other = data.platforms.includes('other');
  if (other && !validText(data.other, 60)) return null;
  const email = data.email === '' ? null : normalizeWaitlistEmail(data.email);
  if (data.email !== '' && !email) return null;
  return {
    platforms: [...new Set(data.platforms)], other: other ? data.other.trim() : null,
    school: data.school.trim(), access: data.access, source: data.source, consent: data.consent, email,
  };
}

let connection;
export function platformStore(sql) {
  return async ({ platforms, other, school, access, source, consent, encryptedEmail, bucket }) => {
    const [row] = await sql`select campus_growth.request_platform(
      ${sql.array(platforms)}::text[], ${other}, ${school}, ${access}, ${source}, ${consent}, ${encryptedEmail}, ${bucket}
    ) as receipt`;
    return row.receipt;
  };
}

function reply(status, receipt) {
  return Response.json(receipt ? { receipt } : { ok: false }, { status, headers: {
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...(status === 405 ? { allow: 'POST' } : {}),
  } });
}

export async function handlePlatforms(request, { env = process.env, save } = {}) {
  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply(403);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return reply(415);
  const input = await readInput(request).catch(() => null);
  if (!input) return reply(400);
  const ip = request.headers.get('x-vercel-forwarded-for')?.trim();
  if (!ip || !isIP(ip)) return reply(503);
  try {
    const key = waitlistKey(env.CAMPUS_PLATFORMS_SECRET);
    if (!save) {
      if (!env.CAMPUS_PLATFORMS_DATABASE_URL) return reply(503);
      connection ??= postgres(env.CAMPUS_PLATFORMS_DATABASE_URL, {
        max: 1, prepare: false, connect_timeout: 5, idle_timeout: 15, onnotice: () => {},
      });
      save = platformStore(connection);
    }
    const { email, ...fields } = input;
    const receipt = await save({
      ...fields, encryptedEmail: email ? encryptWaitlistEmail(email, key) : null,
      bucket: waitlistHash(key, 'platforms:' + new Date().toISOString().slice(0, 10), ip),
    });
    return receipt ? reply(201, receipt) : reply(429);
  } catch {
    return reply(503);
  }
}
export default { fetch: request => handlePlatforms(request) };
