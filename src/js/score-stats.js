/**
 * Score statistics for the Cube Timer.
 *
 * Pure helpers kept free of DOM code so the browser app and Node tests share
 * the same definitions for single results, mo3, ao5, and ao12.
 *
 * Conventions:
 *   - slowest / fastest consider every recorded result
 *   - mo3, ao5, and ao12 use the most recent N results (null when incomplete)
 *   - mo3 is the plain mean of the last 3 results
 *   - ao5 and ao12 drop the single best and worst result before averaging
 */
(function (root, factory) {
  'use strict';

  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    // Browser build: add to the shared namespace created by the other scripts.
    root.CubeTimer = Object.assign(root.CubeTimer || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function asList(results) {
    return Array.isArray(results) ? results : [];
  }

  /**
   * @param {number[]} results Recorded times in milliseconds.
   * @returns {number|null} Slowest result, or null when there are none.
   */
  function slowestTime(results) {
    const list = asList(results);
    return list.length ? Math.max(...list) : null;
  }

  /**
   * @param {number[]} results Recorded times in milliseconds.
   * @returns {number|null} Fastest result, or null when there are none.
   */
  function fastestTime(results) {
    const list = asList(results);
    return list.length ? Math.min(...list) : null;
  }

  function mean(values) {
    if (!values.length) {
      return null;
    }

    let total = 0;
    for (const value of values) {
      total += value;
    }

    return total / values.length;
  }

  /**
   * Mean of the most recent 3 results.
   *
   * @param {number[]} results Recorded times in milliseconds, oldest first.
   * @returns {number|null} Null when fewer than 3 results exist.
   */
  function meanOf3(results) {
    const list = asList(results);
    if (list.length < 3) {
      return null;
    }

    return mean(list.slice(-3));
  }

  /**
   * Trimmed average of the most recent `windowSize` results: the fastest and
   * slowest are discarded and the remaining results are averaged.
   *
   * @param {number[]} results Recorded times in milliseconds, oldest first.
   * @param {number} windowSize Number of recent results in the average.
   * @returns {number|null} Null when fewer than `windowSize` results exist.
   */
  function trimmedAverageOfN(results, windowSize) {
    const list = asList(results);
    if (!Number.isInteger(windowSize) || windowSize < 3 || list.length < windowSize) {
      return null;
    }

    const window = list.slice(-windowSize).sort((a, b) => a - b);
    return mean(window.slice(1, -1));
  }

  /**
   * Computes every value shown in the stats table in one pass.
   *
   * @param {number[]} results Recorded times in milliseconds, oldest first.
   * @returns {{ slowest: number|null, fastest: number|null, mo3: number|null, ao5: number|null, ao12: number|null }}
   */
  function computeStats(results) {
    const list = asList(results);

    return {
      slowest: slowestTime(list),
      fastest: fastestTime(list),
      mo3: meanOf3(list),
      ao5: trimmedAverageOfN(list, 5),
      ao12: trimmedAverageOfN(list, 12),
    };
  }

  /**
   * Compares two stats snapshots and returns each stat's signed change in
   * milliseconds (new minus old). Unchanged or newly unavailable stats are
   * null, as are stats that only just became available.
   *
   * @param {ReturnType<typeof computeStats>|null} previousStats
   * @param {ReturnType<typeof computeStats>|null} nextStats
   * @returns {{ slowest: number|null, fastest: number|null, mo3: number|null, ao5: number|null, ao12: number|null }}
   */
  function computeStatChanges(previousStats, nextStats) {
    const changes = {};

    for (const key of ['slowest', 'fastest', 'mo3', 'ao5', 'ao12']) {
      const previous = previousStats ? previousStats[key] : null;
      const next = nextStats ? nextStats[key] : null;
      const comparable = previous !== null && previous !== undefined && next !== null && next !== undefined;

      changes[key] = comparable && next !== previous ? next - previous : null;
    }

    return changes;
  }

  return Object.freeze({
    slowestTime,
    fastestTime,
    meanOf3,
    trimmedAverageOfN,
    computeStats,
    computeStatChanges,
  });
});
