/**
 * Browser glue for the Cube Timer.
 *
 * Responsibilities kept here (and nowhere else):
 *   - translate engine state changes into colors, labels, and rendered time
 *   - drive the readout with requestAnimationFrame while the timer runs
 *   - forward keyboard and focus events to the TimerEngine
 */
(function () {
  'use strict';

  const { TimerEngine, TimerState, isSpacebarEvent } = window.CubeTimer;

  /** Copy shown next to the keycap for each phase. */
  const INSTRUCTIONS = Object.freeze({
    [TimerState.IDLE]: {
      key: 'Space',
      text: 'Hold until green, then release to start.',
    },
    [TimerState.READY]: {
      key: 'Space',
      text: 'Keep holding — release now to cancel.',
    },
    [TimerState.ARMED]: {
      key: 'Space',
      text: 'Release to start the timer.',
    },
    [TimerState.RUNNING]: {
      key: 'Any key',
      text: 'Press to stop the timer.',
    },
  });

  const root = document.getElementById('timer');
  const display = document.getElementById('timer-display');
  const keycap = document.getElementById('timer-key');
  const instruction = document.getElementById('timer-instruction');
  const aboutButton = document.getElementById('about-button');
  const aboutDialog = document.getElementById('about-dialog');
  const aboutClose = document.getElementById('about-close');

  let frameRequestId = null;
  let displayCharCount = 0;
  let aboutCloseTimerId = null;

  const engine = new TimerEngine({
    onStateChange: handleStateChange,
  });

  /** Paints the elapsed time in total seconds with millisecond precision. */
  function renderTime() {
    const text = window.CubeTimer.formatElapsed(engine.getElapsedMs());

    if (display.textContent !== text) {
      display.textContent = text;
    }

    // Let CSS keep even long totals (e.g. "1234.567") inside the viewport.
    // The style is only touched when the digit count changes, not every frame.
    if (displayCharCount !== text.length) {
      displayCharCount = text.length;
      display.style.setProperty('--display-chars', String(text.length));
    }
  }

  /** Mirrors the engine phase into CSS (`data-state`) and the hint text. */
  function renderState(state) {
    root.dataset.state = state;

    const copy = INSTRUCTIONS[state];
    keycap.textContent = copy.key;
    instruction.textContent = copy.text;
  }

  /** Reacts to every engine transition (idle -> ready -> armed -> running ...). */
  function handleStateChange({ state }) {
    renderState(state);
    renderTime();
    syncAnimationLoop(state);
  }

  /**
   * Runs the readout refresh loop only while timing. Starting the loop here
   * guarantees an immediate first paint; stopping cancels any queued frame.
   */
  function syncAnimationLoop(state) {
    if (state === TimerState.RUNNING) {
      if (frameRequestId === null) {
        frameRequestId = window.requestAnimationFrame(onAnimationFrame);
      }
      return;
    }

    if (frameRequestId !== null) {
      window.cancelAnimationFrame(frameRequestId);
      frameRequestId = null;
    }
  }

  function onAnimationFrame() {
    frameRequestId = null;

    // Defensive guard in case a frame was already queued when the run ended.
    if (engine.getState() !== TimerState.RUNNING) {
      return;
    }

    renderTime();
    frameRequestId = window.requestAnimationFrame(onAnimationFrame);
  }

  function handleKeyDown(event) {
    // While the About dialog is open, leave keyboard handling to the dialog.
    if (aboutDialog.open) {
      return;
    }

    // Stop Space from scrolling the page or activating a focused element.
    // The engine itself decides whether the key changes the timer state.
    if (isSpacebarEvent(event)) {
      event.preventDefault();
    }

    engine.handleKeyDown(event);
  }

  function handleKeyUp(event) {
    if (aboutDialog.open) {
      return;
    }

    // Space's keyup can also activate buttons in some browsers; suppress it.
    if (isSpacebarEvent(event)) {
      event.preventDefault();
    }

    engine.handleKeyUp(event);
  }

  function openAboutDialog() {
    engine.cancelPending();

    if (aboutCloseTimerId !== null) {
      window.clearTimeout(aboutCloseTimerId);
      aboutCloseTimerId = null;
    }

    if (!aboutDialog.open) {
      aboutDialog.showModal();
      // Force the initial hidden style to apply before transitioning in.
      void aboutDialog.offsetWidth;
    }

    aboutDialog.classList.add('is-open');
  }

  function closeAboutDialog() {
    if (!aboutDialog.open || !aboutDialog.classList.contains('is-open') || aboutCloseTimerId !== null) {
      return;
    }

    aboutDialog.classList.remove('is-open');
    aboutCloseTimerId = window.setTimeout(() => {
      aboutCloseTimerId = null;
      if (!aboutDialog.classList.contains('is-open')) {
        aboutDialog.close();
      }
    }, 185);
  }

  function handleAboutCancel(event) {
    // Intercept Escape so the dialog can animate out before closing.
    event.preventDefault();
    closeAboutDialog();
  }

  function handleAboutBackdropClick(event) {
    // Clicks on the backdrop target the dialog element itself.
    if (event.target === aboutDialog) {
      closeAboutDialog();
    }
  }

  function handleAboutDialogClose() {
    aboutDialog.classList.remove('is-open');
    if (aboutCloseTimerId !== null) {
      window.clearTimeout(aboutCloseTimerId);
      aboutCloseTimerId = null;
    }
    aboutButton.focus();
  }

  /** A key released outside the window never fires keyup here, so cancel holds. */
  function cancelPendingHold() {
    engine.cancelPending();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      cancelPendingHold();
    }
  }

  // Initial paint, then listen for global keyboard and focus events.
  renderState(engine.getState());
  renderTime();

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', cancelPendingHold);
  window.addEventListener('pagehide', () => engine.dispose());
  document.addEventListener('visibilitychange', handleVisibilityChange);

  aboutButton.addEventListener('click', openAboutDialog);
  aboutClose.addEventListener('click', closeAboutDialog);
  aboutDialog.addEventListener('cancel', handleAboutCancel);
  aboutDialog.addEventListener('click', handleAboutBackdropClick);
  aboutDialog.addEventListener('close', handleAboutDialogClose);
})();
