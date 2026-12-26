'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isDnfResult,
  slowestTime,
  fastestTime,
  overallAverage,
  meanOf3,
  trimmedAverageOfN,
  computeStats,
  computeStatChanges,
  computeResultDelta,
} = require('../src/js/score-stats.js');

test('empty and short result sets leave unavailable stats as null', () => {
  assert.deepEqual(computeStats([]), {
    slowest: null,
    fastest: null,
    average: null,
    mo3: null,
    ao5: null,
    ao12: null,
  });

  assert.deepEqual(computeStats([1500, 1200]), {
    slowest: 1500,
    fastest: 1200,
    average: 1350,
    mo3: null,
    ao5: null,
    ao12: null,
  });
});

test('overall average covers every recorded result', () => {
  assert.equal(overallAverage([]), null);
  assert.equal(overallAverage([1200, 2400]), 1800);
  assert.equal(overallAverage([9999, 4000, 1200, 3200, 2500, 5000]), (9999 + 4000 + 1200 + 3200 + 2500 + 5000) / 6);
  assert.equal(overallAverage([1000, Infinity]), null);
  assert.equal(overallAverage([{ elapsedMs: 1000, dnf: false }, { elapsedMs: 2000, dnf: true }]), null);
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
    average: 5000,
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
    average: (40000 + 50000 + 60000 + 35000) / 4 - 50000,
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
    average: (1500 + 1200 + 1300) / 3 - (1500 + 1200) / 2,
    mo3: null,
    ao5: null,
    ao12: null,
  });
});

test('computeResultDelta compares a result with the previous attempt', () => {
  assert.equal(computeResultDelta(10000, 9500), -500);
  assert.equal(computeResultDelta({ elapsedMs: 9500, dnf: false }, { elapsedMs: 10250, dnf: false }), 750);
  assert.equal(computeResultDelta(null, 9500), null);
  assert.equal(computeResultDelta(10000, null), null);
  assert.equal(computeResultDelta({ elapsedMs: 10000, dnf: true }, { elapsedMs: 9000, dnf: false }), null);
  assert.equal(computeResultDelta({ elapsedMs: 10000, dnf: false }, { elapsedMs: 9000, dnf: true }), null);
});

test('DNF results are ignored by slowest and fastest', () => {
  const results = [
    { elapsedMs: 4000, dnf: false },
    { elapsedMs: 1200, dnf: true },
    { elapsedMs: 3200, dnf: false },
  ];

  assert.equal(slowestTime(results), 4000);
  assert.equal(fastestTime(results), 3200);
  assert.equal(slowestTime([Infinity, Infinity]), null);
  assert.equal(fastestTime([Infinity, Infinity]), null);
  assert.equal(isDnfResult({ elapsedMs: 1000, dnf: true }), true);
  assert.equal(isDnfResult(1000), false);
});

test('a DNF makes mo3 unavailable', () => {
  assert.equal(meanOf3([1000, 2000, Infinity]), null);
  assert.equal(
    meanOf3([
      { elapsedMs: 1000, dnf: false },
      { elapsedMs: 2000, dnf: true },
      { elapsedMs: 3000, dnf: false },
    ]),
    null
  );

  // A DNF outside the most recent three does not matter.
  assert.equal(meanOf3([Infinity, 1000, 2000, 3000]), 2000);
});

test('one DNF in ao5 or ao12 is dropped as the worst result', () => {
  // Window has one DNF plus 1s, 2s, 3s, 4s: DNF and 1s are dropped, average 2/3/4 = 3s.
  assert.equal(trimmedAverageOfN([1000, 2000, 3000, 4000, Infinity], 5), 3000);
  assert.equal(
    trimmedAverageOfN(
      [
        { elapsedMs: 1000, dnf: false },
        { elapsedMs: 2000, dnf: false },
        { elapsedMs: 3000, dnf: true },
        { elapsedMs: 4000, dnf: false },
        { elapsedMs: 5000, dnf: false },
      ],
      5
    ),
    (2000 + 4000 + 5000) / 3
  );

  const ao12Window = [
    ...Array.from({ length: 11 }, (_, index) => (index + 1) * 1000),
    Infinity,
  ];
  // Drops 1s and DNF, averages 2s through 11s = 6.5s.
  assert.equal(trimmedAverageOfN(ao12Window, 12), 6500);
});

test('two or more DNFs make an average unavailable', () => {
  assert.equal(trimmedAverageOfN([1000, 2000, 3000, Infinity, Infinity], 5), null);
  assert.equal(
    trimmedAverageOfN([...Array.from({ length: 10 }, () => 1000), Infinity, Infinity], 12),
    null
  );
});

test('computeStats handles mixed DNF results across every stat', () => {
  const results = [
    { elapsedMs: 10000, dnf: true },
    { elapsedMs: 1000, dnf: false },
    { elapsedMs: 2000, dnf: false },
    { elapsedMs: 3000, dnf: true },
    { elapsedMs: 4000, dnf: false },
  ];

  assert.deepEqual(computeStats(results), {
    slowest: 4000,
    fastest: 1000,
    average: null,
    mo3: null,
    ao5: null,
    ao12: null,
  });
});
