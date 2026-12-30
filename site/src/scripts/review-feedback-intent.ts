const key = 'campus-review-feedback-intent:v1';
const validOwner = (value: unknown): value is string => typeof value === 'string' && /^campus:(?:google:[0-9]{8,32}|[a-zA-Z0-9_-]{8,100})$/.test(value);
export function rememberReviewFeedback(owner: unknown) {
  if (!validOwner(owner)) return;
  try { sessionStorage.setItem(key, JSON.stringify({ owner, at: Date.now() })); } catch { /* Finishing still opens the history. */ }
}
export function consumeReviewFeedback(owner: unknown): boolean {
  try {
    const raw = sessionStorage.getItem(key); sessionStorage.removeItem(key);
    if (!raw || !validOwner(owner)) return false;
    const intent = JSON.parse(raw);
    return intent.owner === owner && Number.isFinite(intent.at) && intent.at <= Date.now() && intent.at > Date.now() - 10 * 60 * 1000;
  } catch { return false; }
}
