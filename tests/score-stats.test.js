'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  slowestTime,
  fastestTime,
  meanOf3,
  trimmedAverageOfN,
  computeStats,
  computeStatChanges,
} = require('../src/js/score-stats.js');

test('empty and short result sets leave unavailable stats as null', () => {
  assert.deepEqual(computeStats([]), {
    slowest: null,
    fastest: null,
    mo3: null,
    ao5: null,
    ao12: null,
  });

  assert.deepEqual(computeStats([1500, 1200]), {
    slowest: 1500,
    fastest: 1200,
    mo3: null,
    ao5: null,
    ao12: null,
  });
});

test('slowest and fastest cover every recorded result', () => {
  const results = [4000, 1200, 3200, 2500, 5000];
  assert.equal(slowestTime(results), 5000);
  assert.equal(fastestTime(results), 1200);
});

test('mo3 averages the most recent three results', () => {
  assert.equal(meanOf3([1000, 2000, 3000]), 2000);
  assert.equal(meanOf3([9999, 1000, 2000, 3000]), 2000);
  assert.equal(meanOf3([1000, 2000]), null);
});

test('ao5 drops the best and worst of the most recent five results', () => {
  // Middle three of 1s, 2s, 3s, 4s, 5s => (2 + 3 + 4) / 3 = 3 s.
  assert.equal(trimmedAverageOfN([1000, 2000, 3000, 4000, 5000], 5), 3000);

  // Earlier results must not leak into the current rolling average.
  assert.equal(trimmedAverageOfN([100, 9999, 2000, 1000, 4000, 3000, 5000], 5), 3000);
  assert.equal(trimmedAverageOfN([1000, 2000, 3000, 4000], 5), null);
});

test('ao12 drops the best and worst of the most recent twelve results', () => {
  const results = [99999, ...Array.from({ length: 12 }, (_, index) => (index + 1) * 1000)];
  // Drops 1 s and 12 s, averages 2 s through 11 s = 6.5 s.
  assert.equal(trimmedAverageOfN(results, 12), 6500);

  const stats = computeStats(Array.from({ length: 12 }, () => 5000));
  assert.deepEqual(stats, {
    slowest: 5000,
    fastest: 5000,
    mo3: 5000,
    ao5: 5000,
    ao12: 5000,
  });
});

test('computeStatChanges reports signed deltas for changed stats only', () => {
  const before = computeStats([40000, 50000, 60000]);
  const after = computeStats([40000, 50000, 60000, 35000]);

  // Fastest drops 40 -> 35 seconds, slowest stays 60, averages improve.
  assert.deepEqual(computeStatChanges(before, after), {
    slowest: null,
    fastest: -5000,
    mo3: (50000 + 60000 + 35000) / 3 - 50000,
    ao5: null,
    ao12: null,
  });

  // A slower result worsens slowest and leaves fastest untouched.
  const worse = computeStats([40000, 50000, 60000, 35000, 65000]);
  assert.equal(computeStatChanges(after, worse).slowest, 5000);
  assert.equal(computeStatChanges(after, worse).fastest, null);
});

test('computeStatChanges ignores stats that only just became available', () => {
  const before = computeStats([1500, 1200]);
  const after = computeStats([1500, 1200, 1300]);

  assert.deepEqual(computeStatChanges(before, after), {
    slowest: null,
    fastest: null,
    mo3: null,
    ao5: null,
    ao12: null,
  });
});
