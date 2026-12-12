import assert from 'node:assert/strict';
import test from 'node:test';
import { formatAmount, parseAmount } from './money.js';

const XAF = { code: 'XAF', symbol: 'FCFA', decimals: 0 };

test('parses safe nonnegative integer amounts, including grouped text', () => {
  assert.equal(parseAmount(125000), 125000);
  assert.equal(parseAmount('125 000'), 125000);
  assert.equal(parseAmount('125\u00A0000'), 125000);
  assert.equal(parseAmount('0'), 0);
});

test('rejects negative, fractional, malformed, and unsafe amounts', () => {
  for (const value of [-1, -0.5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1.5', '-1', '12 34', '']) {
    assert.throws(() => parseAmount(value));
  }
  assert.throws(() => parseAmount(Number.MAX_SAFE_INTEGER + 1));
});

test('formats with nonbreaking thousands separators and currency symbol', () => {
  assert.equal(formatAmount(125000, XAF), '125\u00A0000 FCFA');
});

test('formats minor units without floating-point arithmetic', () => {
  assert.equal(formatAmount(123456, { code: 'EUR', symbol: '€', decimals: 2 }), '1\u00A0234,56 €');
});

test('rejects invalid format amounts and currency precision', () => {
  assert.throws(() => formatAmount(-1, XAF));
  assert.throws(() => formatAmount(1.2, XAF));
  assert.throws(() => formatAmount(1, { ...XAF, decimals: 7 }));
});
