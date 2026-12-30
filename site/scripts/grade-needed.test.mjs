import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeNeeded } from '../src/scripts/grade-needed.ts';

test('says the grade needed in what is left, and the lower one when the university rounds', () => {
  const { value, text } = gradeNeeded(14 * 20 + 11 * 30, 50, 13);
  assert.equal(value, '13.80');
  assert.match(text, /el 50 % que te falta para llegar a 13\. Si tu universidad redondea desde 12\.5, te basta 12\.80\./);
});
test('never shows a grade that falls short', () => {
  for (let grade = 0; grade <= 20; grade++) for (let weight = 5; weight < 100; weight += 5) {
    const { value } = gradeNeeded(grade * weight, weight, 13);
    if (value === '> 20') { assert.ok((grade * weight + 20 * (100 - weight)) / 100 < 13); continue; }
    const final = (grade * weight + Number(value) * (100 - weight)) / 100;
    assert.ok(final >= 13 - 1e-6, `${grade} con ${weight} %: ${final}`);
  }
});
test('floating point does not add a hundredth', () => {
  assert.equal(gradeNeeded(13 * 70, 70, 13).value, '13.00');
  assert.equal(gradeNeeded(13 * 33.3, 33.3, 13).value, '13.00');
});
test('already passing and out of reach', () => {
  assert.deepEqual(gradeNeeded(20 * 70, 70, 13), { value: '0.00', text: 'Ya llegas a 13, incluso con 0 en el 30 % que te falta.' });
  const lost = gradeNeeded(5 * 80, 80, 13);
  assert.equal(lost.value, '> 20');
  assert.match(lost.text, /llegarías a 8, sin alcanzar 13\.$/);
  // Con 20 se llega a 12,50: solo alcanza si se redondea.
  assert.match(gradeNeeded(5 * 50, 50, 13).text, /llegarías a 12\.5, sin alcanzar 13\. Si tu universidad redondea desde 12\.5, te basta 20\.00\./);
});
test('other passing grades', () => {
  assert.equal(gradeNeeded(10 * 50, 50, 11).value, '12.00');
  assert.doesNotMatch(gradeNeeded(10 * 50, 50, 10.5).text, /redondea/);
});
test('other scales keep their own limits and never assume rounding', () => {
  const chile = { min: 1, max: 7 }, colombia = { min: 0, max: 5 };
  assert.deepEqual(gradeNeeded(3.5 * 60, 60, 4, chile), { value: '4.75', text: 'Es lo que necesitas en el 40 % que te falta para llegar a 4.' });
  assert.deepEqual(gradeNeeded(7 * 70, 70, 4, chile), { value: '1.00', text: 'Ya llegas a 4, incluso con 1 en el 30 % que te falta.' });
  assert.equal(gradeNeeded(2.5 * 70, 70, 3, colombia).value, '4.17');
  assert.deepEqual(gradeNeeded(1 * 80, 80, 3, colombia), { value: '> 5', text: 'Con 5 en el 20 % que te falta llegarías a 1.8, sin alcanzar 3.' });
});
const utp = { name: 'la UTP', from: 11.5 }, usil = { name: 'la USIL', from: 10.5 };
test('a confirmed rounding sets the main result', () => {
  assert.deepEqual(gradeNeeded(10 * 85, 85, 12, undefined, utp), { value: '20.00', text: 'Es lo que necesitas en el 15 % que te falta para llegar a 11.5, que la UTP sube a 12.' });
  assert.equal(gradeNeeded(14 * 20 + 11 * 30, 50, 11, undefined, usil).value, '8.80');
  assert.equal(gradeNeeded(10 * 85, 85, 12).value, '> 20', 'The general calculator only mentions the rounding');
  // En la Continental el 10,50 ya incluye el redondeo: no se ofrece medio punto más.
  assert.deepEqual(gradeNeeded(10 * 50, 50, 10.5), { value: '11.00', text: 'Es lo que necesitas en el 50 % que te falta para llegar a 10.5.' });
});
test('a confirmed rounding also counts when the course is already passed', () => {
  // 14,5 × 80 % = 11,60: aprueba por redondeo aunque no llegue a 12.
  assert.deepEqual(gradeNeeded(14.5 * 80, 80, 12, undefined, utp), { value: '0.00', text: 'Ya apruebas, incluso con 0 en el 20 % que te falta: llegas al menos a 11.5 y la UTP lo sube a 12.' });
  assert.equal(gradeNeeded(16 * 80, 80, 12, undefined, utp).text, 'Ya llegas a 12, incluso con 0 en el 20 % que te falta.');
});
test('out of reach only when the maximum misses the rounding threshold', () => {
  const lost = gradeNeeded(9.9 * 85, 85, 12, undefined, utp);
  assert.deepEqual(lost, { value: '> 20', text: 'Con 20 en el 15 % que te falta llegarías a 11.41, sin alcanzar 11.5, la nota desde la que la UTP sube a 12.' });
});
test('the grade shown with a confirmed rounding never falls short and is never a hundredth too high', () => {
  for (const [passing, from] of [[12, 11.5], [13, 12.5], [11, 10.5]]) for (let grade = 0; grade <= 20; grade += 0.5) for (let weight = 5; weight < 100; weight += 5) {
    const { value } = gradeNeeded(grade * weight, weight, passing, undefined, { name: 'la universidad', from });
    const final = needed => (grade * weight + needed * (100 - weight)) / 100;
    if (value === '> 20') { assert.ok(final(20) < from); continue; }
    assert.ok(final(Number(value)) >= from - 1e-6, `${grade} con ${weight} %: ${value}`);
    if (Number(value) > 0) assert.ok(final(Number(value) - 0.01) < from, `${grade} con ${weight} %: ${value}`);
  }
});

test('where each grade is rounded too, says from which grade the last evaluation is enough', () => {
  const eachGrade = { ...usil, eachGrade: 1 };
  const lower = gradeNeeded(14 * 20 + 11 * 30, 50, 11, undefined, eachGrade);
  assert.equal(lower.value, '8.80');
  assert.match(lower.text, /si te falta solo una necesitas al menos 8\.5, que cuenta como 9\.$/);
  const higher = gradeNeeded(12.7 * 50, 50, 11, undefined, eachGrade);
  assert.equal(higher.value, '8.30');
  assert.match(higher.text, /al menos 8\.5, que cuenta como 9\./);
  assert.doesNotMatch(gradeNeeded(14 * 20 + 11 * 30, 50, 11, undefined, usil).text, /cada evaluación/);
  for (let grade = 5; grade <= 16; grade++) for (const weight of [15, 40, 50, 70, 80]) {
    const enough = Number(gradeNeeded(grade * weight, weight, 11, undefined, eachGrade).text.match(/al menos ([\d.]+), que cuenta/)?.[1]);
    if (!enough) continue;
    const final = whole => (grade * weight + whole * (100 - weight)) / 100;
    assert.ok(final(enough + 0.5) >= 10.5 - 1e-9, `${grade} en ${weight} %`);
    assert.ok(final(enough - 0.5) < 10.5, `${grade} en ${weight} %`);
  }
});

test('rounding to tenths on the 0 to 5 scale', () => {
  const unicesar = { name: 'la Unicesar', from: 2.95, eachGrade: 0.1 }, scale = { min: 0, max: 5 };
  const { value, text } = gradeNeeded(2.5 * 30 + 3 * 30, 60, 3, scale, unicesar);
  assert.equal(value, '3.25');
  assert.match(text, /llegar a 2\.95, que la Unicesar sube a 3\. .*al menos 3\.25, que cuenta como 3\.3\.$/);
  for (let tenths = 15; tenths <= 40; tenths++) for (const weight of [30, 60, 70]) {
    const grade = tenths / 10, counted = Number(gradeNeeded(grade * weight, weight, 3, scale, unicesar).text.match(/que cuenta como ([\d.]+)\.$/)?.[1]);
    if (!counted) continue;
    const final = last => (grade * weight + last * (100 - weight)) / 100;
    assert.ok(final(counted) >= 2.95 - 1e-9, `${grade} en ${weight} %`);
    assert.ok(final(counted - 0.1) < 2.95, `${grade} en ${weight} %`);
  }
});
