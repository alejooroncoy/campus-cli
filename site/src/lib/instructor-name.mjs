// Banner ordena «Apellidos, Nombres». Solo enlazamos un nombre completo inequívoco.
const stop = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'do', 'san']);
export function instructorNameKey(name) {
  const tokens = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').split(' ').filter(t => t.length > 1 && !stop.has(t));
  return [...new Set(tokens)].sort().join(' ');
}
export function matchInstructors(names, professors) {
  const index = new Map();
  for (const professor of professors) {
    const key = instructorNameKey(`${professor.first_name} ${professor.last_name}`);
    if (key) index.set(key, [...(index.get(key) ?? []), professor]);
  }
  const proposed = [];
  for (const name of new Set(names)) {
    const key = instructorNameKey(name), candidates = index.get(key) ?? [];
    if (key.split(' ').length >= 3 && candidates.length === 1) proposed.push({ name, professor: candidates[0] });
  }
  const owners = new Map();
  for (const row of proposed) owners.set(row.professor.id, [...(owners.get(row.professor.id) ?? []), row.name]);
  return Object.fromEntries(proposed.filter(row => owners.get(row.professor.id).length === 1).map(({ name, professor }) => [name, {
    id: Number(professor.id), slug: professor.slug, name: professor.full_name,
  }]));
}
