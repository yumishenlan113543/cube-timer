/**
 * Score statistics for the Cube Timer.
 *
 * Pure helpers kept free of DOM code so the browser app and Node tests share
 * the same definitions for single results, overall average, mo3, ao5, and ao12.
 *
 * A result can be a number of milliseconds or an object such as
 * `{ elapsedMs: 1234, dnf: true }`. DNF results (and non-finite numbers like
 * Infinity) count as the worst possible result but never as slowest/fastest.
 *
 * Conventions:
 *   - slowest / fastest consider finite, non-DNF results only
 *   - average is the plain mean of every result (null if there are none or
 *     any result is a DNF)
 *   - mo3, ao5, and ao12 use the most recent N results (null when incomplete)
 *   - mo3 is the plain mean of the last 3 results (null if any is a DNF)
 *   - ao5 and ao12 drop the single best and worst result before averaging
 *   - one DNF in an ao5/ao12 window acts as the dropped worst result; two or
 *     more DNFs make that statistic unavailable (null)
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
   * Reads the millisecond value from a numeric result or a result object.
   *
   * @param {number|{elapsedMs?: number, time?: number, timeMs?: number, ms?: number}} result
   * @returns {number}
   */
  function resultTime(result) {
    if (typeof result === 'number') {
      return result;
    }

    if (result && typeof result === 'object') {
      for (const key of ['elapsedMs', 'time', 'timeMs', 'ms']) {
        if (typeof result[key] === 'number') {
          return result[key];
        }
      }
    }

    return Number(result);
  }

  /**
   * @param {*} result
   * @returns {boolean} True when the result represents a DNF.
   */
  function isDnfResult(result) {
    if (typeof result === 'number') {
      return !Number.isFinite(result);
    }

    if (result === null || result === undefined) {
      return true;
    }

    if (typeof result === 'string') {
      return result.trim().toUpperCase() === 'DNF';
    }

    if (typeof result === 'object') {
      if (result.dnf || result.isDnf || result.isDNF) {
        return true;
      }
      if (typeof result.status === 'string' && result.status.trim().toUpperCase() === 'DNF') {
        return true;
      }
      return !Number.isFinite(resultTime(result));
    }

    return false;
  }

  function finishedTimes(results) {
    return asList(results)
      .filter((result) => !isDnfResult(result))
      .map(resultTime);
  }

  /**
   * @param {Array<number|object>} results Recorded results.
   * @returns {number|null} Slowest finished result, or null when there are none.
   */
  function slowestTime(results) {
    const times = finishedTimes(results);
    return times.length ? Math.max(...times) : null;
  }

  /**
   * @param {Array<number|object>} results Recorded results.
   * @returns {number|null} Fastest finished result, or null when there are none.
   */
  function fastestTime(results) {
    const times = finishedTimes(results);
    return times.length ? Math.min(...times) : null;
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
   * Plain mean of every recorded result. A single DNF makes the average
   * unavailable because there is no worst-result trim.
   *
   * @param {Array<number|object>} results Recorded results, oldest first.
   * @returns {number|null} Null when there are no results or any is DNF.
   */
  function overallAverage(results) {
    const list = asList(results);
    if (list.length === 0 || list.some(isDnfResult)) {
      return null;
    }

    return mean(list.map(resultTime));
  }

  /**
   * Mean of the most recent 3 results. A single DNF already makes the mean
   * unavailable because mo3 has no worst-result trim.
   *
   * @param {Array<number|object>} results Recorded results, oldest first.
   * @returns {number|null} Null when fewer than 3 results exist or any is DNF.
   */
  function meanOf3(results) {
    const list = asList(results);
    if (list.length < 3) {
      return null;
    }

    const recent = list.slice(-3);
    if (recent.some(isDnfResult)) {
      return null;
    }

    return mean(recent.map(resultTime));
  }

  /**
   * Trimmed average of the most recent `windowSize` results: the fastest and
   * slowest are discarded and the remaining results are averaged. A single DNF
   * is treated as the slowest result and discarded; two or more DNFs make the
   * average unavailable.
   *
   * @param {Array<number|object>} results Recorded results, oldest first.
   * @param {number} windowSize Number of recent results in the average.
   * @returns {number|null} Null when incomplete or when 2+ results are DNF.
   */
  function trimmedAverageOfN(results, windowSize) {
    const list = asList(results);
    if (!Number.isInteger(windowSize) || windowSize < 3 || list.length < windowSize) {
      return null;
    }

    const recent = list.slice(-windowSize);
    const dnfCount = recent.filter(isDnfResult).length;
    if (dnfCount >= 2) {
      return null;
    }

    const sorted = recent
      .filter((result) => !isDnfResult(result))
      .map(resultTime)
      .sort((a, b) => a - b);

    // A DNF already occupies the dropped worst slot, so only drop the best.
    return dnfCount === 1 ? mean(sorted.slice(1)) : mean(sorted.slice(1, -1));
  }

  /**
   * Computes every value shown in the stats table in one pass.
   *
   * @param {Array<number|object>} results Recorded results, oldest first.
   * @returns {{ slowest: number|null, fastest: number|null, average: number|null, mo3: number|null, ao5: number|null, ao12: number|null }}
   */
  function computeStats(results) {
    const list = asList(results);

    return {
      slowest: slowestTime(list),
      fastest: fastestTime(list),
      average: overallAverage(list),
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
   * @returns {{ slowest: number|null, fastest: number|null, average: number|null, mo3: number|null, ao5: number|null, ao12: number|null }}
   */
  function computeStatChanges(previousStats, nextStats) {
    const changes = {};

    for (const key of ['slowest', 'fastest', 'average', 'mo3', 'ao5', 'ao12']) {
      const previous = previousStats ? previousStats[key] : null;
      const next = nextStats ? nextStats[key] : null;
      const comparable = previous !== null && previous !== undefined && next !== null && next !== undefined;

      changes[key] = comparable && next !== previous ? next - previous : null;
    }

    return changes;
  }

  /**
   * Computes how a result compares with the previous result, in milliseconds
   * (current minus previous). DNF results have no comparable time, so the
   * delta is null when either result is missing or a DNF.
   *
   * @param {number|object|null|undefined} previousResult
   * @param {number|object|null|undefined} currentResult
   * @returns {number|null}
   */
  function computeResultDelta(previousResult, currentResult) {
    if (previousResult === null || previousResult === undefined) {
      return null;
    }
    if (currentResult === null || currentResult === undefined) {
      return null;
    }
    if (isDnfResult(previousResult) || isDnfResult(currentResult)) {
      return null;
    }

    return resultTime(currentResult) - resultTime(previousResult);
  }

  return Object.freeze({
    isDnfResult,
    slowestTime,
    fastestTime,
    overallAverage,
    meanOf3,
    trimmedAverageOfN,
    computeStats,
    computeStatChanges,
    computeResultDelta,
  });
});
