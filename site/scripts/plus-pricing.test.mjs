import test from 'node:test';
import assert from 'node:assert/strict';
import {formatMoney,priceCopy,showPlusPrice} from '../src/scripts/plus-pricing.ts';
test('el precio viene del servidor y conserva el importe de órdenes históricas y multimoneda',()=>{
 assert.equal(formatMoney(1500,'PEN'),'S/15');
 assert.equal(formatMoney(500,'USD'),'US$5');
 assert.equal(priceCopy({monthlyPriceCents:1500,firstMonthCents:1000,manualActivation:true}),'S/10 por mes · Precio fundador');
 assert.equal(priceCopy({monthlyPriceCents:1500,firstMonthCents:1500,manualActivation:true}),'S/15 por mes');
 assert.equal(priceCopy({currency:'USD',monthlyPriceCents:500,firstMonthCents:500,manualActivation:true}),'US$5 por mes');
 assert.equal(priceCopy({currency:'USD',monthlyPriceCents:1500,firstMonthCents:500,manualActivation:true}),'US$5 por mes');
 assert.equal(priceCopy({monthlyPriceCents:1000,firstMonthCents:500,manualActivation:false}),'S/5 por tu orden pendiente; luego S/10 por mes');
 for(const firstMonthCents of [undefined,0,-100,NaN])assert.equal(priceCopy({firstMonthCents}),null);
 const node={hidden:true,textContent:''};showPlusPrice({querySelectorAll:()=>[node]},{monthlyPriceCents:1500,firstMonthCents:1500});assert.equal(node.textContent,'S/15 por mes');assert.equal(node.hidden,false);
});
