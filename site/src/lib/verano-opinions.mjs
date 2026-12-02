import { instructorNameKey } from './instructor-name.mjs';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const score = (value, scale) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= scale ? value : null;
const text = (value, max = 4000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const comments = (items, scale) => (Array.isArray(items) ? items : []).filter(r => text(r?.text)).slice(0, 3).map(r => ({
  text: text(r.text), rating: score(r.rating, scale), course: text(r.course, 160),
  date: text(r.dateLabel || r.createdAt || r.date, 60),
}));
const externalURL = (value, source) => {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.protocol !== 'https:') return null;
    if (source === 'profematch' && url.origin === 'https://profematchperu.com' && /^\/u\/upc\/profesor\/[1-9]\d*-[a-z0-9-]+\/?$/.test(url.pathname)) return url.href;
    if (source === 'misprofesores' && url.origin === 'https://peru.misprofesores.com' && /^\/profesores\/[A-Za-z0-9-]+_[1-9]\d*\/?$/.test(url.pathname)) return url.href;
  } catch { /* Una fuente inválida no se convierte en un enlace. */ }
  return null;
};

/** Una fuente conserva su escala y sus comentarios; nunca calculamos una media entre fuentes. */
export function summerOpinions(data, expected) {
  const professor = data?.professor;
  if (professor?.id !== expected.id || professor.universitySlug !== 'upc'
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(professor.slug ?? '')
    || instructorNameKey(professor.name) !== instructorNameKey(expected.name)) throw Error('professor_identity_mismatch');
  const sources = [];
  if (count(data.stats?.reviewCount) > 0) sources.push({
    label: 'Campus', scale: 10, score: score(data.stats.averageRating, 10), ratingCount: count(data.stats.ratingCount),
    reviewCount: count(data.stats.reviewCount), comments: comments(data.reviews, 10), url: null, course: '', unavailable: false,
  });
  const catalog = data.catalogReviews;
  const catalogURL = (catalog?.sourceUrls ?? []).map(url => externalURL(url, 'misprofesores')).find(Boolean);
  if (catalog?.source === 'misprofesores' && catalog.scale === 10 && catalogURL && count(catalog.stats?.reviewCount) > 0) sources.push({
    label: 'MisProfesores', scale: 10, score: score(catalog.stats.averageRating, 10), ratingCount: count(catalog.stats.ratingCount),
    reviewCount: count(catalog.stats.reviewCount), comments: comments(catalog.reviews, 10), url: catalogURL, course: '', unavailable: false,
  });
  for (const source of Array.isArray(data.externalRatings) ? data.externalRatings : []) {
    const url = externalURL(source.sourceUrl, 'profematch');
    if (source.source !== 'profematch' || source.scale !== 5 || !url || !count(source.ratingCount)) continue;
    sources.push({ label: 'ProfeMatch', scale: 5, score: score(source.score, 5), ratingCount: count(source.ratingCount),
      reviewCount: count(source.ratingCount), comments: comments(source.comments, 5), url,
      course: text(source.courseLabel, 160), unavailable: source.commentsStatus !== 'available' });
  }
  return { href: `/profes/upc/${professor.slug}/`, sources };
}
