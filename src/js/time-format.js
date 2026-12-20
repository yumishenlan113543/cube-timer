/**
 * Time formatting for the Cube Timer.
 *
 * Kept as a standalone module so both the browser app and the Node tests can
 * use exactly the same rounding rules for the displayed value.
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

  /**
   * Truncates a duration to whole milliseconds.
   *
   * Truncation (rather than rounding) guarantees the display never shows a
   * time that the stopwatch has not reached yet, e.g. 999.9 ms stays "0.999".
   *
   * @param {number} elapsedMs Raw elapsed time in milliseconds.
   * @returns {number} Non-negative whole milliseconds.
   */
  function toWholeMilliseconds(elapsedMs) {
    if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
      return 0;
    }

    return Math.floor(elapsedMs);
  }

  /**
   * Formats a duration as total seconds with exactly three decimal places.
   *
   * Splitting seconds and milliseconds manually avoids floating-point formatting
   * surprises (such as "1.005" rounding to "1.00") and makes the decimal places
   * exact for every input.
   *
   * @param {number} elapsedMs Raw elapsed time in milliseconds.
   * @returns {string} For example "0.000", "9.876", or "61.500".
   */
  function formatElapsed(elapsedMs) {
    const wholeMs = toWholeMilliseconds(elapsedMs);
    const totalSeconds = Math.floor(wholeMs / 1000);
    const milliseconds = String(wholeMs % 1000).padStart(3, '0');

    return `${totalSeconds}.${milliseconds}`;
  }

  /**
   * Formats a signed difference in milliseconds as seconds, trimming trailing
   * zeros so a whole-second change reads as "-5" instead of "-5.000".
   *
   * @param {number} deltaMs Difference in milliseconds (new minus old).
   * @returns {string} For example "-5", "+1.5", "-0.125", or "0".
   */
  function formatDelta(deltaMs) {
    if (!Number.isFinite(deltaMs)) {
      return '0';
    }

    const wholeAbsMs = toWholeMilliseconds(Math.abs(deltaMs));
    if (wholeAbsMs === 0) {
      return '0';
    }

    const sign = deltaMs < 0 ? '-' : '+';
    const trimmed = formatElapsed(wholeAbsMs).replace(/\.?0+$/, '');
    return `${sign}${trimmed}`;
  }

  return Object.freeze({
    toWholeMilliseconds,
    formatElapsed,
    formatDelta,
  });
});
