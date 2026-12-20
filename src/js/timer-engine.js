/**
 * Cube Timer state machine and stopwatch.
 *
 * This module contains no DOM code. It receives keyboard events, owns the
 * timing rules, and reports state changes to the application layer. Clocks and
 * timers are injectable so the exact same logic can be tested with fake time.
 *
 * State flow (a hold is Space down, or two fingers on a touchscreen):
 *
 *   idle --hold down--> ready --hold 1 s--> armed
 *    ^                   |                   |
 *    |                   | hold up           | hold up
 *    |                   v                   v
 *    +---(cancelled)-----+                running
 *    ^                                        |
 *    +---------------fresh input down---------+
 *
 * Colors and labels are presentation concerns handled by app.js.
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

  /** The four phases of the timer. Values double as `data-state` attributes. */
  const TimerState = Object.freeze({
    IDLE: 'idle',
    READY: 'ready',
    ARMED: 'armed',
    RUNNING: 'running',
  });

  /** How long Space must be held in the red ready phase before it turns green. */
  const HOLD_DURATION_MS = 1000;

  function noop() {}

  /**
   * Detects a spacebar key event across modern and legacy browsers.
   *
   * `code` describes the physical key, so this also works on keyboard layouts
   * where the spacebar's `key` value is not a plain space character.
   *
   * @param {KeyboardEvent} event
   * @returns {boolean}
   */
  function isSpacebarEvent(event) {
    return Boolean(event) && (event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar');
  }

  class TimerEngine {
    /**
     * @param {object} [options]
     * @param {() => number} [options.now] Monotonic clock in milliseconds.
     * @param {(callback: Function, delayMs: number) => *} [options.setTimeout]
     * @param {(timerId: *) => void} [options.clearTimeout]
     * @param {number} [options.holdDurationMs] Override for tests; defaults to 1 s.
     * @param {(change: { state: string, previousState: string }) => void} [options.onStateChange]
     */
    constructor(options = {}) {
      this._now = options.now || (() => performance.now());
      this._schedule = options.setTimeout || ((callback, delayMs) => setTimeout(callback, delayMs));
      this._cancelSchedule = options.clearTimeout || ((timerId) => clearTimeout(timerId));
      this._holdDurationMs =
        typeof options.holdDurationMs === 'number' ? options.holdDurationMs : HOLD_DURATION_MS;
      this._onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : noop;

      this._state = TimerState.IDLE;
      this._lastResultMs = 0;
      this._startedAtMs = null;
      this._holdTimerId = null;
    }

    /** @returns {string} One of the TimerState values. */
    getState() {
      return this._state;
    }

    /**
     * Returns the value the display should currently show:
     *   - idle: the last stopped result (0 before the first run or after a cancel)
     *   - ready / armed: 0, because pressing Space prepares a fresh attempt
     *   - running: live elapsed time
     *
     * @returns {number} Elapsed milliseconds, never negative.
     */
    getElapsedMs() {
      if (this._state === TimerState.RUNNING) {
        return Math.max(0, this._now() - this._startedAtMs);
      }

      if (this._state === TimerState.IDLE) {
        return this._lastResultMs;
      }

      return 0;
    }

    /**
     * Handles one keydown event.
     *
     * Auto-repeat events are ignored so holding Space cannot restart the hold
     * countdown and holding the stop key cannot leak into the next attempt.
     *
     * @param {KeyboardEvent} event
     */
    handleKeyDown(event) {
      if (!event || event.repeat) {
        return;
      }

      // While running, the first fresh key press of any kind stops the clock.
      if (this._state === TimerState.RUNNING) {
        this.handleStop();
        return;
      }

      // Outside a run only Space matters, and only from the idle phase.
      if (!isSpacebarEvent(event)) {
        return;
      }

      this.handleHoldStart();
    }

    /**
     * Handles one keyup event. Only releasing Space has an effect.
     *
     * @param {KeyboardEvent} event
     */
    handleKeyUp(event) {
      if (!isSpacebarEvent(event)) {
        return;
      }

      this.handleHoldEnd();
    }

    /**
     * Starts a hold from idle (Space down or two fingers on screen). Ignored
     * in every other state so overlapping inputs cannot restart a countdown.
     */
    handleHoldStart() {
      if (this._state !== TimerState.IDLE) {
        return;
      }

      this._enterReady();
    }

    /**
     * Ends a hold (Space up or the touch gesture dropping below two fingers):
     *   - ready: cancel the attempt and return to idle
     *   - armed: start the stopwatch
     */
    handleHoldEnd() {
      if (this._state === TimerState.READY) {
        // Releasing before green cancels; _enterReady already reset the display.
        this._clearHoldTimer();
        this._setState(TimerState.IDLE);
        return;
      }

      if (this._state === TimerState.ARMED) {
        // Record the start time before notifying listeners so their first
        // render already sees the running clock at 0 ms.
        this._startedAtMs = this._now();
        this._setState(TimerState.RUNNING);
      }
    }

    /** Stops a running attempt; has no effect in any other state. */
    handleStop() {
      if (this._state !== TimerState.RUNNING) {
        return;
      }

      this._finishRun();
    }

    /**
     * Cancels a pending hold if focus is lost during ready or armed. A running
     * attempt is deliberately left alone because it is stopped by a key press.
     */
    cancelPending() {
      if (this._state !== TimerState.READY && this._state !== TimerState.ARMED) {
        return;
      }

      this._clearHoldTimer();
      this._lastResultMs = 0;
      this._setState(TimerState.IDLE);
    }

    /** Releases any pending hold timer when the page is being torn down. */
    dispose() {
      this._clearHoldTimer();
    }

    _enterReady() {
      this._clearHoldTimer();

      // A new attempt always starts from zero, replacing the previous result.
      this._lastResultMs = 0;
      this._setState(TimerState.READY);

      this._holdTimerId = this._schedule(() => {
        this._holdTimerId = null;

        // The holder may have released or focus may have been lost meanwhile.
        if (this._state === TimerState.READY) {
          this._setState(TimerState.ARMED);
        }
      }, this._holdDurationMs);
    }

    _finishRun() {
      const elapsedMs = Math.max(0, this._now() - this._startedAtMs);

      // Store the result before notifying listeners so their idle render shows
      // the final time rather than 0.000.
      this._startedAtMs = null;
      this._lastResultMs = elapsedMs;
      this._setState(TimerState.IDLE);
    }

    _clearHoldTimer() {
      if (this._holdTimerId !== null) {
        this._cancelSchedule(this._holdTimerId);
        this._holdTimerId = null;
      }
    }

    _setState(nextState) {
      if (nextState === this._state) {
        return;
      }

      const previousState = this._state;
      this._state = nextState;
      this._onStateChange({ state: nextState, previousState });
    }
  }

  return Object.freeze({
    TimerEngine,
    TimerState,
    HOLD_DURATION_MS,
    isSpacebarEvent,
  });
});
