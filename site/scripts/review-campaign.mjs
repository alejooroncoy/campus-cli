// Defaults to a read-only audience preview. --create-drafts creates isolated Resend segments and drafts.
// Credentials stay in the environment. No emails or student names are written to disk or stdout.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import postgres from 'postgres';

const universities = [
  { databaseSlug: 'universidad-peruana-de-ciencias-aplicadas', slug: 'upc', name: 'UPC', campaign: '2026120101' },
  { databaseSlug: 'universidad-privada-del-norte', slug: 'upn', name: 'UPN', campaign: '2026120102' },
  { databaseSlug: 'universidad-de-lima', slug: 'ulima', name: 'Universidad de Lima', campaign: '2026120103' },
  { databaseSlug: 'universidad-de-palermo', slug: 'palermo', name: 'Universidad de Palermo', campaign: '2026120104' },
  { databaseSlug: 'universidad-cesar-vallejo', slug: 'ucv', name: 'UCV', campaign: '2026120105' },
];
const createDrafts = process.argv.includes('--create-drafts');
if (process.argv.some(arg => arg === '--send')) throw Error('This preparation command does not send campaigns.');
const out = resolve(process.env.CAMPUS_CAMPAIGN_OUTPUT ?? '../output/review-campaign-2026-12-01');
await mkdir(out, { recursive: true, mode: 0o700 });
const journalPath = resolve(out, 'resend-drafts.json');
let journal = { campaigns: {} };
try { journal = JSON.parse(await readFile(journalPath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const save = () => writeFile(journalPath, JSON.stringify(journal, null, 2) + '\n', { mode: 0o600 });
const hash = value => createHash('sha256').update(value).digest('hex');
let lastRequest = 0;
async function api(path, options = {}, notFound = false) {
  if (!process.env.RESEND_API_KEY) throw Error('RESEND_API_KEY is required to create drafts');
  const wait = Math.max(0, 600 - (Date.now() - lastRequest));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastRequest = Date.now();
  const response = await fetch('https://api.resend.com' + path, {
    ...options, headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (notFound && response.status === 404) return null;
  const value = await response.json();
  if (!response.ok) throw Error(`Resend ${response.status}: ${value.name ?? 'request_failed'}`);
  return value;
}
const sql = postgres(process.env.CAMPUS_CAMPAIGN_DATABASE_URL ?? process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connect_timeout: 15 });
let accounts;
try {
  accounts = await sql.begin(async db => {
    await db`set transaction read only`;
    return db`
      select lower(trim(a.email)) as email, u.slug as database_slug
      from account a
      join university u on u.id = a.university_id
      left join campus_analytics_account audience on audience.account_id = a.id
      where a.campus_account_id is not null and a.verified_at is not null
        and a.university_source = 'declarado' and not a.blocked
        and coalesce(audience.audience, 'customer') = 'customer'
        and a.email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        and exists (select 1 from professor p where p.university_id = u.id)
    `;
  });
} finally { await sql.end(); }
// A shared email with conflicting universities is excluded, never assigned by guesswork.
const byEmail = new Map();
for (const account of accounts) {
  const values = byEmail.get(account.email) ?? new Set(); values.add(account.database_slug); byEmail.set(account.email, values);
}
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const previews = [];
if (createDrafts) {
  const domains = await api('/domains');
  if (!domains.data?.some(domain => domain.name === 'campuscli.com' && domain.status === 'verified' && domain.capabilities?.sending === 'enabled')) throw Error('The Campus sender domain must be verified');
}
for (const university of universities) {
  const eligible = [...byEmail].filter(([, values]) => values.size === 1 && values.has(university.databaseSlug)).map(([email]) => email);
  const link = `https://campuscli.com/profes/${university.slug}/?utm_source=email&utm_medium=email&utm_campaign=${university.campaign}#catalog-query`;
  const subject = `¿Cómo te fue con tus profes? · ${university.name}`;
  const text = `Hola,\n\n¿Ya llevaste un curso en la ${university.name}? Cuenta cómo te fue con tu profesor y ayuda a quienes van a elegir su próxima sección.\n\n¿Cómo explica? ¿Cómo evalúa? ¿Qué te hubiera servido saber antes de llevarlo? Comparte tu experiencia, sea buena, regular o mala.\n\nBusca a tu profesor, abre su ficha y elige «Escribir una reseña». Necesitas entrar con tu cuenta Campus. Tú revisas y confirmas antes de enviar; tu nombre no se muestra en la reseña.\n\nEscribir mi reseña: ${link}\n\nGracias por ayudar al siguiente ciclo.\nEl equipo de Campus\n\nRecibes este correo porque tienes una cuenta Campus con esta universidad confirmada en tu perfil. Campus es un proyecto independiente de tu universidad.\nDejar de recibir estos correos: {{{RESEND_UNSUBSCRIBE_URL}}}`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f4f8f8;color:#102a3a;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden">Ayuda a quienes van a elegir a sus profes en ${escape(university.name)}.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:32px 16px"><table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width:560px;margin:auto;background:#fff;border:1px solid #d4e1e6"><tr><td style="padding:32px"><p style="margin:0 0 28px;font-size:22px;font-weight:700">Campus</p><h1 style="font-size:30px;line-height:1.2;margin:0 0 24px">Tu experiencia ayuda al próximo ciclo.</h1><p style="font-size:16px;line-height:1.7">¿Ya llevaste un curso en la <strong>${escape(university.name)}</strong>? Cuenta cómo te fue con tu profesor y ayuda a quienes van a elegir su próxima sección.</p><p style="font-size:16px;line-height:1.7">¿Cómo explica? ¿Cómo evalúa? ¿Qué te hubiera servido saber antes de llevarlo? Comparte tu experiencia, sea buena, regular o mala.</p><p style="font-size:16px;line-height:1.7">Busca a tu profesor, abre su ficha y elige «Escribir una reseña». Entras con tu cuenta Campus, revisas y confirmas antes de enviar.</p><p style="margin:28px 0"><a href="${escape(link)}" style="display:inline-block;background:#102a3a;color:#fff;font-size:16px;line-height:1.5;font-weight:700;text-decoration:none;padding:15px 22px;border-radius:8px">Escribir mi reseña</a></p><p style="font-size:14px;line-height:1.7;color:#506d7f">Tu nombre no se muestra en la reseña.</p><p style="font-size:16px;line-height:1.7">Gracias por ayudar al siguiente ciclo.<br>El equipo de Campus</p></td></tr><tr><td style="padding:24px 32px;border-top:1px solid #d4e1e6;font-size:12px;line-height:1.7;color:#506d7f">Recibes este correo porque tienes una cuenta Campus con esta universidad confirmada en tu perfil. Campus es un proyecto independiente de tu universidad.<br><a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#076583">Dejar de recibir estos correos</a></td></tr></table></td></tr></table></body></html>`;
  await writeFile(resolve(out, `${university.slug}.html`), html);
  await writeFile(resolve(out, `${university.slug}.txt`), `Asunto: ${subject}\n\n${text}\n`);
  const preview = { university: university.slug, name: university.name, campaign: university.campaign, subject, eligible: eligible.length, link };
  previews.push(preview);
  if (!createDrafts || !eligible.length) continue;
  const saved = journal.campaigns[university.slug] ?? { contacts: {}, contentHash: hash(html + text + subject) };
  if (saved.contentHash !== hash(html + text + subject)) throw Error('Campaign content changed: review the existing draft before replacing it');
  journal.campaigns[university.slug] = saved;
  if (!saved.segmentId) {
    const segment = await api('/segments', { method: 'POST', body: JSON.stringify({ name: `Campus · Reseñas ${university.slug.toUpperCase()} · 20261201` }) });
    saved.segmentId = segment.id; await save();
  }
  let included = 0, unsubscribed = 0;
  for (const email of eligible) {
    const emailHash = hash(email);
    let contact = await api('/contacts/' + encodeURIComponent(email), {}, true);
    if (contact?.unsubscribed === true) { unsubscribed++; continue; }
    if (!contact) contact = await api('/contacts', { method: 'POST', body: JSON.stringify({ email }) });
    if (!saved.contacts[emailHash]) {
      await api(`/contacts/${contact.id}/segments/${saved.segmentId}`, { method: 'POST', body: '{}' });
      saved.contacts[emailHash] = contact.id; await save();
    }
    included++;
  }
  saved.included = included; saved.unsubscribed = unsubscribed; await save();
  if (!included) continue;
  if (!saved.broadcastId) {
    const broadcast = await api('/broadcasts', { method: 'POST', body: JSON.stringify({
      name: `Campus · Reseñas ${university.slug.toUpperCase()} · 20261201`,
      segment_id: saved.segmentId, from: 'Campus <info@campuscli.com>', reply_to: 'info@campuscli.com', subject, html, text, send: false,
    }) });
    saved.broadcastId = broadcast.id; await save();
  }
  const draft = await api('/broadcasts/' + saved.broadcastId);
  if (draft.status !== 'draft') throw Error('The existing broadcast is no longer a draft; do not create or send a duplicate');
  if (draft.segment_id !== saved.segmentId) throw Error('Unexpected segment in broadcast');
  Object.assign(preview, { included, unsubscribed, broadcastId: saved.broadcastId, segmentId: saved.segmentId, status: draft.status });
  console.log(JSON.stringify(preview));
}
await writeFile(resolve(out, 'campaign-preview.json'), JSON.stringify(previews, null, 2) + '\n');
console.log(JSON.stringify({ mode: createDrafts ? 'drafts_created' : 'read_only_preview', campaigns: previews, sent: 0 }));
