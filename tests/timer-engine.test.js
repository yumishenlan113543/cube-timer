'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { formatElapsed } = require('../src/js/time-format.js');
const {
  TimerEngine,
  TimerState,
  HOLD_DURATION_MS,
  isSpacebarEvent,
} = require('../src/js/timer-engine.js');

/** Builds an engine driven by a controllable fake clock and fake hold timer. */
function createHarness() {
  let now = 10_000;
  let nextTimerId = 1;
  const timers = new Map();
  const stateChanges = [];

  const engine = new TimerEngine({
    now: () => now,
    setTimeout: (callback, delayMs) => {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { callback, runAt: now + delayMs });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    onStateChange: ({ state, previousState }) => {
      stateChanges.push({ state, previousState });
    },
  });

  return {
    engine,
    stateChanges,

    /** Moves fake time forward, firing any scheduled callbacks that are due. */
    advance(ms) {
      const target = now + ms;

      for (;;) {
        let due = null;

        for (const [id, timer] of timers) {
          if (timer.runAt <= target && (due === null || timer.runAt < due.timer.runAt)) {
            due = { id, timer };
          }
        }

        if (due === null) {
          break;
        }

        timers.delete(due.id);
        now = due.timer.runAt;
        due.timer.callback();
      }

      now = target;
    },

    get pendingTimerCount() {
      return timers.size;
    },
  };
}

function spaceEvent(repeat = false) {
  return { code: 'Space', key: ' ', repeat };
}

function letterEvent(key = 'a', repeat = false) {
  return { code: `Key${key.toUpperCase()}`, key, repeat };
}

/** Holds Space for the full 1 s and releases it, leaving the engine running. */
function startRunning(harness) {
  harness.engine.handleKeyDown(spaceEvent());
  harness.advance(HOLD_DURATION_MS);
  harness.engine.handleKeyUp(spaceEvent());
  assert.equal(harness.engine.getState(), TimerState.RUNNING);
}

test('recognizes the spacebar from key or code and rejects other keys', () => {
  assert.equal(HOLD_DURATION_MS, 1000);
  assert.equal(isSpacebarEvent({ code: 'Space' }), true);
  assert.equal(isSpacebarEvent({ key: ' ' }), true);
  assert.equal(isSpacebarEvent({ key: 'Spacebar' }), true);
  assert.equal(isSpacebarEvent({ code: 'KeyA', key: 'a' }), false);
  assert.equal(isSpacebarEvent(null), false);
});

test('starts idle, showing 0.000, and ignores keys other than Space', () => {
  const { engine, stateChanges } = createHarness();

  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(formatElapsed(engine.getElapsedMs()), '0.000');

  engine.handleKeyDown(letterEvent('a'));
  engine.handleKeyDown({ code: 'Enter', key: 'Enter', repeat: false });
  engine.handleKeyUp(spaceEvent());

  assert.equal(engine.getState(), TimerState.IDLE);
  assert.deepEqual(stateChanges, []);
});

test('pressing Space enters the red ready phase and arms after 1 s', () => {
  const harness = createHarness();
  const { engine, stateChanges } = harness;

  engine.handleKeyDown(spaceEvent());
  assert.equal(engine.getState(), TimerState.READY);
  assert.equal(engine.getElapsedMs(), 0);

  harness.advance(999);
  assert.equal(engine.getState(), TimerState.READY);

  harness.advance(1);
  assert.equal(engine.getState(), TimerState.ARMED);
  assert.equal(engine.getElapsedMs(), 0);

  assert.deepEqual(stateChanges, [
    { state: TimerState.READY, previousState: TimerState.IDLE },
    { state: TimerState.ARMED, previousState: TimerState.READY },
  ]);
});

test('releasing Space while red cancels back to idle and disarms the hold timer', () => {
  const harness = createHarness();
  const { engine, stateChanges } = harness;

  engine.handleKeyDown(spaceEvent());
  harness.advance(500);
  engine.handleKeyUp(spaceEvent());

  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(engine.getElapsedMs(), 0);
  assert.equal(harness.pendingTimerCount, 0);

  // Passing the original 1 s deadline must not arm or start anything.
  harness.advance(5000);
  assert.equal(engine.getState(), TimerState.IDLE);
  assert.deepEqual(stateChanges, [
    { state: TimerState.READY, previousState: TimerState.IDLE },
    { state: TimerState.IDLE, previousState: TimerState.READY },
  ]);
});

test('releasing Space after green starts timing from zero', () => {
  const harness = createHarness();
  const { engine } = harness;

  engine.handleKeyDown(spaceEvent());
  harness.advance(HOLD_DURATION_MS);
  assert.equal(engine.getState(), TimerState.ARMED);
  assert.equal(harness.pendingTimerCount, 0);

  engine.handleKeyUp(spaceEvent());
  assert.equal(engine.getState(), TimerState.RUNNING);
  assert.equal(engine.getElapsedMs(), 0);

  harness.advance(1234.9);
  assert.equal(formatElapsed(engine.getElapsedMs()), '1.234');
});

test('any fresh key press stops the run and keeps the final result in idle', () => {
  for (const keyEvent of [
    letterEvent('a'),
    { code: 'Enter', key: 'Enter', repeat: false },
    { code: 'ShiftLeft', key: 'Shift', repeat: false },
    spaceEvent(),
  ]) {
    const harness = createHarness();
    const { engine } = harness;

    startRunning(harness);
    harness.advance(4321);
    engine.handleKeyDown(keyEvent);

    assert.equal(engine.getState(), TimerState.IDLE, `stop key: ${keyEvent.key}`);
    assert.equal(engine.getElapsedMs(), 4321);
    assert.equal(formatElapsed(engine.getElapsedMs()), '4.321');

    // Idle must keep showing the stopped result rather than live time.
    harness.advance(900);
    assert.equal(engine.getElapsedMs(), 4321);

    // The Space keyup left over from starting must not disturb the idle state.
    engine.handleKeyUp(spaceEvent());
    assert.equal(engine.getState(), TimerState.IDLE);
  }
});

test('auto-repeat keydown events never restart a hold or stop a run', () => {
  const harness = createHarness();
  const { engine } = harness;

  engine.handleKeyDown(spaceEvent());
  harness.advance(500);
  engine.handleKeyDown(spaceEvent(true)); // OS repeat while still red
  assert.equal(engine.getState(), TimerState.READY);

  harness.advance(500);
  assert.equal(engine.getState(), TimerState.ARMED);
  engine.handleKeyDown(spaceEvent(true)); // OS repeat while green
  assert.equal(engine.getState(), TimerState.ARMED);

  engine.handleKeyUp(spaceEvent());
  assert.equal(engine.getState(), TimerState.RUNNING);

  harness.advance(750);
  engine.handleKeyDown(letterEvent('a', true)); // held key from elsewhere
  assert.equal(engine.getState(), TimerState.RUNNING);
  assert.equal(engine.getElapsedMs(), 750);

  engine.handleKeyDown(letterEvent('a')); // fresh press finally stops it
  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(engine.getElapsedMs(), 750);

  // Repeats of the stop key after stopping must not start a new ready phase.
  engine.handleKeyDown(spaceEvent(true));
  assert.equal(engine.getState(), TimerState.IDLE);
});

test('a new Space press after a stop resets the display and replaces the result', () => {
  const harness = createHarness();
  const { engine, stateChanges } = harness;

  startRunning(harness);
  harness.advance(2500);
  engine.handleKeyDown(letterEvent('a'));
  assert.equal(formatElapsed(engine.getElapsedMs()), '2.500');

  // Starting another attempt clears the previous result immediately.
  engine.handleKeyDown(spaceEvent());
  assert.equal(engine.getState(), TimerState.READY);
  assert.equal(formatElapsed(engine.getElapsedMs()), '0.000');

  // Cancelling leaves 0.000 on display; the old result is gone for good.
  engine.handleKeyUp(spaceEvent());
  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(formatElapsed(engine.getElapsedMs()), '0.000');

  assert.deepEqual(
    stateChanges.map(({ state }) => state),
    [TimerState.READY, TimerState.ARMED, TimerState.RUNNING, TimerState.IDLE, TimerState.READY, TimerState.IDLE],
  );
});

test('non-Space keyup events and Space keyups outside armed are ignored', () => {
  const harness = createHarness();
  const { engine } = harness;

  engine.handleKeyUp(letterEvent('a')); // idle
  engine.handleKeyDown(letterEvent('a')); // idle
  engine.handleKeyUp(spaceEvent()); // idle
  assert.equal(engine.getState(), TimerState.IDLE);

  engine.handleKeyDown(spaceEvent());
  engine.handleKeyUp(letterEvent('a')); // ready, not Space
  assert.equal(engine.getState(), TimerState.READY);

  harness.advance(HOLD_DURATION_MS);
  engine.handleKeyUp(letterEvent('a')); // armed, not Space
  assert.equal(engine.getState(), TimerState.ARMED);

  engine.handleKeyUp(spaceEvent());
  assert.equal(engine.getState(), TimerState.RUNNING);

  engine.handleKeyUp(spaceEvent()); // running, second release
  assert.equal(engine.getState(), TimerState.RUNNING);
});

test('cancelPending aborts ready and armed holds but leaves a run untouched', () => {
  // Focus loss while red.
  const ready = createHarness();
  ready.engine.handleKeyDown(spaceEvent());
  ready.advance(500);
  ready.engine.cancelPending();
  assert.equal(ready.engine.getState(), TimerState.IDLE);
  assert.equal(ready.pendingTimerCount, 0);
  ready.advance(HOLD_DURATION_MS);
  assert.equal(ready.engine.getState(), TimerState.IDLE);

  // Focus loss while green; a later Space release must not start the timer.
  const armed = createHarness();
  armed.engine.handleKeyDown(spaceEvent());
  armed.advance(HOLD_DURATION_MS);
  assert.equal(armed.engine.getState(), TimerState.ARMED);
  armed.engine.cancelPending();
  assert.equal(armed.engine.getState(), TimerState.IDLE);
  armed.engine.handleKeyUp(spaceEvent());
  assert.equal(armed.engine.getState(), TimerState.IDLE);

  // Focus loss while running does not stop or reset the stopwatch.
  const running = createHarness();
  startRunning(running);
  running.advance(600);
  running.engine.cancelPending();
  assert.equal(running.engine.getState(), TimerState.RUNNING);
  running.advance(400);
  assert.equal(running.engine.getElapsedMs(), 1000);
});

test('dispose releases a pending hold timer without changing the visible time', () => {
  const harness = createHarness();
  const { engine } = harness;

  engine.handleKeyDown(spaceEvent());
  assert.equal(harness.pendingTimerCount, 1);

  engine.dispose();
  assert.equal(harness.pendingTimerCount, 0);
  assert.equal(engine.getState(), TimerState.READY);
});

test('hold start/end methods drive the same flow for touch input', () => {
  const harness = createHarness();
  const { engine, stateChanges } = harness;

  engine.handleHoldEnd(); // idle: no effect
  assert.equal(engine.getState(), TimerState.IDLE);

  engine.handleHoldStart();
  assert.equal(engine.getState(), TimerState.READY);
  assert.equal(engine.getElapsedMs(), 0);

  // A second start while holding must not restart the countdown.
  harness.advance(600);
  engine.handleHoldStart();
  harness.advance(400);
  assert.equal(engine.getState(), TimerState.ARMED);

  engine.handleHoldEnd();
  assert.equal(engine.getState(), TimerState.RUNNING);

  harness.advance(1250);
  engine.handleHoldStart(); // ignored while running
  assert.equal(engine.getState(), TimerState.RUNNING);

  engine.handleStop();
  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(formatElapsed(engine.getElapsedMs()), '1.250');

  engine.handleStop(); // idle: no effect
  assert.equal(engine.getState(), TimerState.IDLE);

  engine.handleHoldStart();
  engine.handleHoldEnd(); // release before green cancels
  assert.equal(engine.getState(), TimerState.IDLE);
  assert.equal(formatElapsed(engine.getElapsedMs()), '0.000');

  assert.deepEqual(
    stateChanges.map(({ state }) => state),
    [
      TimerState.READY,
      TimerState.ARMED,
      TimerState.RUNNING,
      TimerState.IDLE,
      TimerState.READY,
      TimerState.IDLE,
    ],
  );
});
