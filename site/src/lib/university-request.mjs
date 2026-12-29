const platforms = new Set(['Blackboard', 'Moodle', 'Classroom', 'Canvas', 'Brightspace', 'Otra', 'No sé']);

function line(value, limit) {
  if (typeof value !== 'string' || value.length > limit || /[\p{Cc}\p{Zl}\p{Zp}<>]/u.test(value)) return '';
  const trimmed = value.trim().replace(/ +/g, ' ');
  return /\p{L}/u.test(trimmed) ? trimmed : '';
}

function mobile(value, country) {
  if (typeof value !== 'string' || value.length > 26) return '';
  let phone = value.trim().replace(/[ ().-]/g, '');
  if (/^(?:per[uú]|pe)$/i.test(country) && /^(51)?9\d{8}$/.test(phone)) phone = '+51' + phone.slice(-9);
  if (phone.startsWith('+51')) return /^\+519\d{8}$/.test(phone) ? phone : '';
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : '';
}

// Solo necesitamos el dominio. El enlace pegado puede incluir una sesión o una clase privada.
function portalOrigin(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const raw = value.trim();
  if (!raw) return '';
  if (/[\s\\@]/.test(raw) || (/^[a-z]+:/i.test(raw) && !/^https?:\/\//i.test(raw))) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) || url.port || url.username || url.password) return null;
    return url.hostname.length <= 253 ? url.origin : null;
  } catch { return null; }
}

export function validateUniversityRequest(input) {
  const university = line(input.university, 140);
  if (university.length < 2) return { field: 'university', message: 'Escribe el nombre de tu universidad.' };
  const country = line(input.country, 60);
  if (country.length < 2) return { field: 'country', message: 'Escribe el país de tu universidad.' };
  const platform = input.platform === '' || input.platform == null ? 'No sé' : input.platform;
  if (!platforms.has(platform)) return { field: 'platform', message: 'Elige la plataforma o selecciona «No sé».' };
  const otherPlatform = platform === 'Otra' ? line(input.otherPlatform, 80) : '';
  if (platform === 'Otra' && !otherPlatform) return { field: 'otherPlatform', message: 'Escribe el nombre de la plataforma.' };
  const portal = portalOrigin(input.portal ?? '');
  if (platform === 'No sé' && portal === '') return { field: 'portal', message: 'Pega el enlace de tu aula virtual o elige la plataforma que usas.' };
  if (portal === null) return { field: 'portal', message: 'Revisa la dirección de tu aula virtual. Por ejemplo, aula.tuuniversidad.edu.pe.' };
  const student = line(input.student, 80);
  if (!student) return { field: 'student', message: 'Escribe tu nombre.' };
  const phone = mobile(input.phone, country);
  if (!phone) return { field: 'phone', message: 'Revisa tu celular e incluye el código de país, por ejemplo +51 987 654 321.' };
  if (input.consent !== 'on') return { field: 'consent', message: 'Autoriza el contacto por WhatsApp para enviar la solicitud.' };
  return { data: { university, country, platform, otherPlatform, portal, student, phone, consent: input.consent } };
}
