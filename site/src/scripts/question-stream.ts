import type { CampusSession } from './campus-session';
import { questionFailure } from './question-retry';

type Answer = {
  answer: string;
  usage?: CampusSession['usage'];
  conversationId?: string;
  title?: string;
  miupcReconnectRequired?: boolean;
  upcReconnectRequired?: boolean;
  miupcConnectionRestored?: boolean;
};

// The server can commit a sample after its stream breaks. Only read that
// conversation with the same cookie. Never repeat the metered POST.
async function savedSample(id: string, question: string, signal?: AbortSignal): Promise<Answer | undefined> {
  const timeout = AbortSignal.timeout(10_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  for (const delay of [0, 1000, 2500, 4000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    deadline.throwIfAborted();
    const res = await fetch('/api/app/profes/conversation?id=' + id, {
      credentials: 'same-origin', cache: 'no-store', signal: deadline,
    });
    if (!res.ok) return;
    const page = await res.json();
    if (page?.conversationId !== id || page.hasMore !== false || !Array.isArray(page.messages)) return;
    if (!page.messages.length) continue;
    const [user, reply] = page.messages;
    if (page.messages.length !== 2 || user?.role !== 'user' || user.content !== question ||
        reply?.role !== 'assistant' || typeof reply.content !== 'string' || !reply.content.trim()) return;
    return { conversationId: id, answer: reply.content, usage: { period: 'sample', remaining: 0, limit: 1 } };
  }
}

export async function readQuestionReply(
  body: ReadableStream<Uint8Array>, question: string, onActivity: (activity: string) => void, signal?: AbortSignal,
): Promise<Answer> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let sampleId: string | undefined;
  let failure: unknown = new Error('Campus no devolvió una respuesta.');
  try {
    reading: while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try { chunk = await reader.read(); }
      catch (error) { failure = error; break; }
      const lines = (pending + decoder.decode(chunk.value, { stream: !chunk.done })).split('\n');
      pending = chunk.done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        let event;
        try { event = JSON.parse(line); }
        catch (error) {
          if (!chunk.done || !sampleId) throw error;
          failure = error;
          break reading;
        }
        if (event.type === 'error') throw questionFailure(event.error ?? 'No pudimos completar la consulta.', event.code);
        if (event.type === 'status') {
          if (typeof event.sampleConversationId === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(event.sampleConversationId)) {
            sampleId = event.sampleConversationId;
          }
          if (event.activity) onActivity(event.activity);
        }
        if (event.type === 'answer' && typeof event.answer === 'string' && event.answer.trim()) return event;
      }
      if (chunk.done) break;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (sampleId && !signal?.aborted) {
    const recovered = await savedSample(sampleId, question, signal).catch(() => undefined);
    signal?.throwIfAborted();
    if (recovered) return recovered;
  }
  throw failure;
}
