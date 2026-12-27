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
test('names the university when its regulation confirms the rounding', () => {
  assert.match(gradeNeeded(12 * 40 + 9 * 20, 60, 12, undefined, 'la UTP').text, /Como la UTP redondea desde 11\.5, te basta 12\.25\./);
  // En la Continental el 10,50 ya incluye el redondeo: no se ofrece medio punto más.
  assert.doesNotMatch(gradeNeeded(10 * 50, 50, 10.5, undefined, 'la Continental').text, /redondea/);
});
