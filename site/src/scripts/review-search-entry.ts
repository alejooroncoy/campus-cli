import {professorUniversity} from '../lib/professor-universities.mjs';

/** A search link proposes a name and university. It never selects or creates a professor. */
export function readReviewSearchEntry(search: string): {query: string; university: string | null} | null {
  const params = new URLSearchParams(search);
  const raw = (params.get('q') ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const query = raw.length <= 80 ? raw : '';
  const university = professorUniversity(params.get('university'))?.slug ?? null;
  return query || university ? {query, university} : null;
}
