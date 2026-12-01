import {test} from 'node:test';import assert from 'node:assert/strict';
import {readPrefilledQuestion,takePrefilledQuestion,PREFILLED_QUESTION_MAX} from '../src/scripts/prefilled-question.ts';
import {createConversationDrafts,restoreConversationDrafts,markGuestDraftHandoff} from '../src/scripts/conversation-drafts.ts';

test('la pregunta del enlace se limpia y respeta el tope',()=>{
 assert.equal(readPrefilledQuestion('?pregunta=%C2%BFC%C3%B3mo%20eval%C3%BAa%3F'),'¿Cómo evalúa?');
 assert.equal(readPrefilledQuestion('?pregunta=%20uno%0A%0Ados%09'),'uno dos');
 assert.equal(readPrefilledQuestion('?pregunta='+'a'.repeat(PREFILLED_QUESTION_MAX)),'a'.repeat(PREFILLED_QUESTION_MAX));
 assert.equal(readPrefilledQuestion('?pregunta='+'a'.repeat(PREFILLED_QUESTION_MAX+1)),'');
 assert.equal(readPrefilledQuestion('?otra=1'),'');assert.equal(readPrefilledQuestion(''),'');
});
test('se quita de la URL y conserva lo demás',()=>{
 const calls=[];const history={state:{a:1},replaceState:(state,_,url)=>calls.push([state,url])};
 assert.equal(takePrefilledQuestion({href:'https://campuscli.com/app/asistente/?pregunta=Hola&modal=review#x',search:'?pregunta=Hola&modal=review'},history),'Hola');
 assert.deepEqual(calls,[[{a:1},'/app/asistente/?modal=review#x']]);
 calls.length=0;assert.equal(takePrefilledQuestion({href:'https://campuscli.com/app/asistente/',search:''},history),'');assert.equal(calls.length,0);
});
test('un invitado que tiene que entrar recupera la pregunta en su cuenta',()=>{
 const values=new Map();const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 // Lo que hace restoreAccessDraft: restaura (el cuadro vacío no deja borrador) y aplica la pregunta del enlace.
 const guest=restoreConversationDrafts('guest',storage,createConversationDrafts(),false,null,'');
 guest.set(null,'¿Cómo evalúa Ana en Base de Datos?');
 assert.equal(guest.get(null),'¿Cómo evalúa Ana en Base de Datos?');
 markGuestDraftHandoff(storage); // «Crear cuenta o iniciar sesión».
 const account=restoreConversationDrafts('account:ana@example.org',storage,createConversationDrafts(),false,null,'');
 assert.equal(account.get(null),'¿Cómo evalúa Ana en Base de Datos?');
});
