'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { formatElapsed, formatDelta, toWholeMilliseconds } = require('../src/js/time-format.js');

test('formats elapsed milliseconds as total seconds with three decimals', () => {
  const cases = [
    [0, '0.000'],
    [1, '0.001'],
    [42, '0.042'],
    [999, '0.999'],
    [1000, '1.000'],
    [1234, '1.234'],
    [9005, '9.005'],
    [9999, '9.999'],
    [10000, '10.000'],
    [61500, '61.500'],
    [599999, '599.999'],
    [600000, '600.000'],
    [3599999, '3599.999'],
    [3600000, '3600.000'],
    [3661234, '3661.234'],
  ];

  for (const [input, expected] of cases) {
    assert.equal(formatElapsed(input), expected, `${input} ms`);
  }
});

test('truncates fractional milliseconds so the display never runs ahead', () => {
  assert.equal(formatElapsed(999.9), '0.999');
  assert.equal(formatElapsed(1000.99), '1.000');
  assert.equal(formatElapsed(1234.9999), '1.234');
  assert.equal(toWholeMilliseconds(1999.999), 1999);
});

test('clamps invalid or negative durations to zero', () => {
  for (const invalid of [Number.NaN, -1, -0.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(toWholeMilliseconds(invalid), 0);
    assert.equal(formatElapsed(invalid), '0.000');
  }
});

test('formats signed stat differences in seconds without trailing zeros', () => {
  const cases = [
    [0, '0'],
    [-5000, '-5'],
    [5000, '+5'],
    [-1500, '-1.5'],
    [125, '+0.125'],
    [-999, '-0.999'],
    [60000, '+60'],
    [0.5, '0'],
    [Number.NaN, '0'],
  ];

  for (const [input, expected] of cases) {
    assert.equal(formatDelta(input), expected, `${input} ms`);
  }
});
