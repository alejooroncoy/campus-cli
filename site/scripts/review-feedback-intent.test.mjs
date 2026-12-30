import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/scripts/review-feedback-intent.ts'],bundle:true,format:'esm',write:false});
const {rememberReviewFeedback:remember,consumeReviewFeedback:consume}=await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const values=new Map();globalThis.sessionStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
const a='campus:google:123456789012345678901',b='campus:google:223456789012345678901';
assert.equal(consume(a),false);remember(a);assert.equal(consume(a),true);assert.equal(consume(a),false,'One finish click is consumed once');
remember(a);assert.equal(consume(b),false,'A shared browser cannot pass the prompt to another account');assert.equal(consume(a),false);
for(const owner of ['private@example.test','anonymous',undefined]){remember(owner);assert.equal(values.size,0);}
const key='campus-review-feedback-intent:v1';
for(const value of ['bad',JSON.stringify({owner:a,at:Date.now()-11*60*1000}),JSON.stringify({owner:a,at:Date.now()+60000})]){values.set(key,value);assert.equal(consume(a),false);assert.equal(values.size,0);}
globalThis.sessionStorage={getItem:()=>{throw Error('Storage denied');},setItem:()=>{throw Error('Storage denied');},removeItem:()=>{throw Error('Storage denied');}};
assert.doesNotThrow(()=>remember(a));assert.equal(consume(a),false);
console.log('Review feedback intent: account isolation, one-time consumption, expiry and storage denial passed.');
