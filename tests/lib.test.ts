import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLate, parseMoney, whatsappUrl } from '../src/lib.ts';

test('parseMoney entende os formatos usados no Brasil', () => {
  const cases: [string, number | null][] = [['1.234,56', 123456], ['1234.56', 123456], ['R$ 80', 8000], ['1.500', 150000], ['0,1', 10], ['19,99', 1999], ['', null], ['abc', null], ['-5', null], ['1,234', null]];
  for (const [input, expected] of cases) assert.equal(parseMoney(input), expected, input);
});
test('whatsappUrl acrescenta o código do Brasil só quando falta', () => {
  assert.match(whatsappUrl('(11) 95555-0100', 'oi'), /wa\.me\/5511955550100\?/);
  assert.match(whatsappUrl('+55 11 95555-0100', 'oi'), /wa\.me\/5511955550100\?/);
});
test('isLate ignora ordens prontas', () => {
  assert.equal(isLate({ dueDate: '2020-01-01', status: 'repairing' }), true);
  assert.equal(isLate({ dueDate: '2020-01-01', status: 'ready' }), false);
  assert.equal(isLate({ dueDate: null, status: 'repairing' }), false);
});
