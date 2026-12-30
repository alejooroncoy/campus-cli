import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const {outputFiles} = await build({ entryPoints: [new URL('../src/scripts/question-stream.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false });
const {readQuestionReply} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const id = '25b00419-ca32-4544-904a-bd45370ded30';
const status = JSON.stringify({ type: 'status', activity: 'connecting', sampleConversationId: id }) + '\n';
const question = '¿Quién enseña?';
const messages = [{role:'user',content:question},{role:'assistant',content:'Respuesta'}];
const page = {conversationId:id, hasMore:false, messages};
function stream(text, drop = false) {
  const bytes = new TextEncoder().encode(text);
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index < bytes.length) controller.enqueue(bytes.slice(index, ++index));
      else if (drop) controller.error(new TypeError('network interrupted'));
      else controller.close();
    }
  });
}

test('lost guest response reads only the reserved conversation until the answer commits', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    return Response.json(calls.length < 3 ? {...page, messages:[]} : page);
  });
  const activities = [];
  const result = await readQuestionReply(stream(status, true), question, value => activities.push(value));
  assert.deepEqual(activities, ['connecting']);
  assert.deepEqual(result, {conversationId:id, answer:'Respuesta', usage:{remaining:0,limit:1,period:'sample'}});
  assert.deepEqual(calls, Array(3).fill('/api/app/profes/conversation?id=' + id));
});

test('a missing or partial terminal line can recover, never using unrelated history', async t => {
  let response = page;
  t.mock.method(globalThis, 'fetch', async () => Response.json(response));
  for (const ending of ['', '{"type":"ans']) {
    assert.equal((await readQuestionReply(stream(status + ending), question, () => {})).answer, 'Respuesta');
  }
  for (response of [{...page,conversationId:'other'}, {...page,hasMore:true}, {...page,messages:messages.slice(0,1)}, {...page,messages:[{role:'user',content:'Otra'},messages[1]]}]) {
    await assert.rejects(readQuestionReply(stream(status), question, () => {}), /no devolvió/);
  }
});

test('complete UTF-8 answers, explicit failures, cancellation and ordinary chats never trigger recovery', async t => {
  const lookup = t.mock.method(globalThis, 'fetch', async () => Response.json(page));
  const answer = {type:'answer',answer:'sí',conversationId:id,miupcReconnectRequired:true};
  assert.deepEqual(await readQuestionReply(stream(status + JSON.stringify(answer)), question, () => {}), answer);
  await assert.rejects(readQuestionReply(stream(status + '{"type":"error","code":"AI_FAILED"}\n'), question, () => {}), {campusRetryable:true});
  await assert.rejects(readQuestionReply(stream(status, true), question, () => {}, AbortSignal.abort()), /network/);
  for (const text of ['{"type":"status"}\n',status.replace(id,'../other')]) {
    await assert.rejects(readQuestionReply(stream(text,true), question, () => {}), /network/);
  }
  assert.equal(lookup.mock.callCount(),0);
});
