/**
 * Browser glue for the Cube Timer.
 *
 * Responsibilities kept here (and nowhere else):
 *   - translate engine state changes into colors, labels, and rendered time
 *   - drive the readout with requestAnimationFrame while the timer runs
 *   - forward keyboard, touch, and focus events to the TimerEngine
 */
(function () {
  'use strict';

  const { TimerEngine, TimerState, isSpacebarEvent } = window.CubeTimer;

  /** Copy shown next to the keycap for each phase on keyboard devices. */
  const KEYBOARD_INSTRUCTIONS = Object.freeze({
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

  /** Two-finger touch equivalent for phones and other touch-first devices. */
  const TOUCH_INSTRUCTIONS = Object.freeze({
    [TimerState.IDLE]: {
      key: '2 fingers',
      text: 'Long-press the screen with two fingers until green, then lift to start.',
    },
    [TimerState.READY]: {
      key: '2 fingers',
      text: 'Keep holding — lift now to cancel.',
    },
    [TimerState.ARMED]: {
      key: '2 fingers',
      text: 'Lift to start the timer.',
    },
    [TimerState.RUNNING]: {
      key: 'Touch',
      text: 'Touch the screen to stop the timer.',
    },
  });

  const root = document.getElementById('timer');
  const display = document.getElementById('timer-display');
  const fastestBanner = document.getElementById('timer-fastest');
  const resultDelta = document.getElementById('timer-result-delta');
  const resultDeltaText = document.getElementById('timer-result-delta-text');
  const keycap = document.getElementById('timer-key');
  const instruction = document.getElementById('timer-instruction');
  const stepKey = document.getElementById('timer-step-key');
  const stepRelease = document.getElementById('timer-step-release');
  const stepStop = document.getElementById('timer-step-stop');
  const aboutButton = document.getElementById('about-button');
  const aboutDialog = document.getElementById('about-dialog');
  const aboutClose = document.getElementById('about-close');

  const scoresPanel = document.getElementById('scores-panel');
  const scoresPanelCard = scoresPanel.querySelector('.scores__panel');
  const scoresButton = document.getElementById('scores-button');
  const scoresDialog = document.getElementById('scores-dialog');
  const scoresDialogClose = document.getElementById('scores-dialog-close');
  const scoresDialogContent = document.getElementById('scores-dialog-content');
  const scoreList = document.getElementById('score-list');
  const resultsCount = document.getElementById('results-count');
  const resetButton = document.getElementById('reset-button');
  const statElements = Object.freeze({
    slowest: document.getElementById('stat-slowest'),
    fastest: document.getElementById('stat-fastest'),
    average: document.getElementById('stat-average'),
    mo3: document.getElementById('stat-mo3'),
    ao5: document.getElementById('stat-ao5'),
    ao12: document.getElementById('stat-ao12'),
  });

  const EMPTY_STAT = '\u2014';

  /** Completed attempts oldest first: `{ elapsedMs, dnf }` with whole milliseconds. */
  const results = [];

  /** Signed difference of the latest stopped attempt from the prior overall average, in ms. */
  let resultSummary = null;

  /** Whether the latest stopped attempt beat the previous fastest record. */
  let fastestRecord = false;

  let frameRequestId = null;
  let displayCharCount = 0;
  let aboutCloseTimerId = null;
  let scoresCloseTimerId = null;
  let listCollapseAnimation = null;
  let listRenderGeneration = 0;

  const activeTouchPointers = new Set();
  let holdBlockedUntilTouchesEnd = false;

  function detectTouchFirstDevice() {
    if (typeof window.matchMedia !== 'function') {
      return 'ontouchstart' in window;
    }

    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  }

  const touchFirstDevice = detectTouchFirstDevice();
  let touchHints = touchFirstDevice;

  if (touchFirstDevice) {
    root.classList.add('is-touch-first');
  }

  function isAnyDialogOpen() {
    return aboutDialog.open || scoresDialog.open;
  }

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

  /** Toggles a callout's visibility so CSS can animate it in or out. */
  function setCalloutVisible(element, visible) {
    element.classList.toggle('is-visible', visible);
    element.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  /** Paints the "Fastest!" banner above the readout while idle after a new record. */
  function renderFastestRecord() {
    const visible = fastestRecord && engine.getState() === TimerState.IDLE;
    setCalloutVisible(fastestBanner, visible);
  }

  /** Paints the latest stopped result's difference from the prior overall average. */
  function renderResultSummary() {
    if (resultSummary === null || engine.getState() !== TimerState.IDLE) {
      setCalloutVisible(resultDelta, false);
      return;
    }

    const deltaMs = resultSummary;
    const deltaText = deltaMs === null ? '0' : window.CubeTimer.formatDelta(deltaMs);

    if (deltaText === '0') {
      setCalloutVisible(resultDelta, false);
      resultDeltaText.textContent = '';
      resultDelta.classList.remove('timer__result--better', 'timer__result--worse');
    } else {
      resultDeltaText.textContent = deltaText;
      resultDelta.classList.toggle('timer__result--better', deltaMs < 0);
      resultDelta.classList.toggle('timer__result--worse', deltaMs > 0);
      setCalloutVisible(resultDelta, true);
    }
  }

  /** Paints one stat value and, when the latest result changed it, its delta. */
  function renderStat(element, value, deltaMs) {
    const valueNode = document.createElement('span');
    valueNode.className = 'stat__value';
    valueNode.textContent = value === null ? EMPTY_STAT : window.CubeTimer.formatElapsed(value);

    const nodes = [valueNode];

    if (deltaMs !== null) {
      const deltaText = window.CubeTimer.formatDelta(deltaMs);
      if (deltaText !== '0') {
        const deltaNode = document.createElement('span');
        deltaNode.className = `stat__delta stat__delta--${deltaMs < 0 ? 'better' : 'worse'}`;
        deltaNode.textContent = `(${deltaText})`;
        nodes.push(' ', deltaNode);
      }
    }

    element.replaceChildren(...nodes);
  }

  /** Rebuilds the results list from `results`, newest first. */
  function renderResults() {
    const ordered = results.slice().reverse();

    if (ordered.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'scores__empty';
      empty.textContent = 'No results yet';
      scoreList.replaceChildren(empty);
      return;
    }

    const items = ordered.map((result, offset) => {
      const resultIndex = results.length - 1 - offset;
      const item = document.createElement('li');
      item.className = result.dnf ? 'score score--dnf' : 'score';

      const index = document.createElement('span');
      index.className = 'score__index';
      index.textContent = `#${results.length - offset}`;

      const time = document.createElement('span');
      time.className = 'score__time';
      time.textContent = result.dnf
        ? 'DNF'
        : window.CubeTimer.formatElapsed(result.elapsedMs);

      const dnfButton = document.createElement('button');
      dnfButton.type = 'button';
      dnfButton.className = 'score__dnf';
      dnfButton.dataset.resultIndex = String(resultIndex);
      dnfButton.setAttribute('aria-pressed', String(Boolean(result.dnf)));
      dnfButton.setAttribute(
        'aria-label',
        `${result.dnf ? 'Unmark' : 'Mark'} result #${resultIndex + 1} as DNF`
      );
      dnfButton.title = result.dnf ? 'Unmark DNF' : 'Mark as DNF';
      dnfButton.textContent = 'DNF';

      item.append(index, time, dnfButton);
      return item;
    });

    scoreList.replaceChildren(...items);
  }

  /** Paints the result counter and stats table from `results`. */
  function renderScoreSummary(previousStats = null) {
    resultsCount.textContent = String(results.length);

    const stats = window.CubeTimer.computeStats(results);
    const changes = previousStats
      ? window.CubeTimer.computeStatChanges(previousStats, stats)
      : null;

    for (const key of Object.keys(statElements)) {
      renderStat(statElements[key], stats[key], changes ? changes[key] : null);
    }
  }

  function cancelListCollapseAnimation() {
    if (listCollapseAnimation !== null) {
      listCollapseAnimation.cancel();
      listCollapseAnimation = null;
    }
  }

  /** Rebuilds the results list and the stats table from `results`. */
  function renderScores(previousStats = null) {
    listRenderGeneration += 1;
    cancelListCollapseAnimation();
    renderResults();
    renderScoreSummary(previousStats);
  }

  function recordResult(elapsedMs) {
    const previousStats = window.CubeTimer.computeStats(results);
    const elapsed = window.CubeTimer.toWholeMilliseconds(elapsedMs);
    const result = { elapsedMs: elapsed, dnf: false };

    resultSummary = window.CubeTimer.computeResultDelta(previousStats.average, result);
    fastestRecord = previousStats.fastest !== null && elapsed < previousStats.fastest;
    results.push(result);
    renderScores(previousStats);
  }

  /** Toggles the DNF flag on a result and refreshes the list and stats. */
  function toggleResultDnf(resultIndex) {
    const result = results[resultIndex];
    if (!result) {
      return;
    }

    const previousStats = window.CubeTimer.computeStats(results);
    result.dnf = !result.dnf;
    renderScores(previousStats);
  }

  /** Clears all recorded results, stats, and the results list. */
  function resetScores() {
    if (results.length === 0) {
      return;
    }

    results.length = 0;
    resultSummary = null;
    fastestRecord = false;
    renderFastestRecord();
    renderResultSummary();
    renderScoreSummary();

    const items = Array.from(scoreList.querySelectorAll('.score'));
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (
      items.length === 0 ||
      reduceMotion ||
      typeof scoreList.animate !== 'function'
    ) {
      renderScores();
      return;
    }

    listRenderGeneration += 1;
    const generation = listRenderGeneration;
    cancelListCollapseAnimation();

    const listRect = scoreList.getBoundingClientRect();

    // Measure the empty placeholder off-screen so the collapse ends at the
    // exact height it will occupy, avoiding a layout snap when it appears.
    const placeholder = document.createElement('li');
    placeholder.className = 'scores__empty';
    placeholder.textContent = 'No results yet';
    placeholder.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;width:${listRect.width}px`;
    scoreList.append(placeholder);
    const placeholderHeight = placeholder.getBoundingClientRect().height;
    placeholder.remove();

    items.forEach((item, index) => {
      if (typeof item.animate !== 'function') {
        return;
      }

      item.animate(
        [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(-4px) scale(0.96)' },
        ],
        {
          duration: 150,
          delay: Math.min(index, 8) * 12,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          fill: 'both',
        }
      );
    });

    const animation = scoreList.animate(
      [
        { height: `${listRect.height}px`, overflow: 'hidden' },
        { height: `${placeholderHeight}px`, overflow: 'hidden' },
      ],
      {
        duration: 240,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        fill: 'forwards',
      }
    );

    listCollapseAnimation = animation;

    animation.finished
      .then(() => {
        if (generation !== listRenderGeneration) {
          return;
        }
        cancelListCollapseAnimation();
        renderScores();
        const empty = scoreList.querySelector('.scores__empty');
        if (empty) {
          empty.classList.add('scores__empty--enter');
        }
      })
      .catch(() => {
        if (generation === listRenderGeneration) {
          cancelListCollapseAnimation();
        }
      });
  }

  function handleScoreListClick(event) {
    if (!event.target || typeof event.target.closest !== 'function') {
      return;
    }

    const button = event.target.closest('.score__dnf');
    if (!button || !scoreList.contains(button)) {
      return;
    }

    const resultIndex = Number(button.dataset.resultIndex);
    if (Number.isInteger(resultIndex)) {
      toggleResultDnf(resultIndex);
    }
  }

  /** Mirrors the engine phase into CSS (`data-state` / `data-scores`) and the hint text. */
  function renderState(state) {
    root.dataset.state = state;

    // The score panel floats aside during idle phases and hides while timing.
    const scoresHidden = state === TimerState.RUNNING;
    root.dataset.scores = scoresHidden ? 'hidden' : 'visible';
    scoresPanel.setAttribute('aria-hidden', scoresHidden ? 'true' : 'false');

    const instructions = touchHints ? TOUCH_INSTRUCTIONS : KEYBOARD_INSTRUCTIONS;
    const copy = instructions[state];
    keycap.textContent = copy.key;
    instruction.textContent = copy.text;

    stepKey.textContent = touchHints ? '2 fingers' : 'Space';
    stepRelease.textContent = touchHints ? 'Lift to start' : 'Release to start';
    stepStop.textContent = touchHints ? 'Touch stops' : 'Any key stops';

    renderFastestRecord();
    renderResultSummary();
  }

  /** Reacts to every engine transition (idle -> ready -> armed -> running ...). */
  function handleStateChange({ state, previousState }) {
    // A run always ends in idle with the final elapsed time still readable.
    if (previousState === TimerState.RUNNING && state === TimerState.IDLE) {
      recordResult(engine.getElapsedMs());
    }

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
    // While a dialog is open, leave keyboard handling to the dialog.
    if (isAnyDialogOpen()) {
      return;
    }

    // Phones use the two-finger gesture; ignore Space key events there.
    if (touchFirstDevice && isSpacebarEvent(event)) {
      return;
    }

    // "R" resets all scores on desktop while the timer is not running.
    if (
      !touchFirstDevice &&
      !event.repeat &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      (event.key === 'r' || event.key === 'R') &&
      engine.getState() === TimerState.IDLE
    ) {
      event.preventDefault();
      resetScores();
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
    if (isAnyDialogOpen()) {
      return;
    }

    if (touchFirstDevice && isSpacebarEvent(event)) {
      return;
    }

    // Space's keyup can also activate buttons in some browsers; suppress it.
    if (isSpacebarEvent(event)) {
      event.preventDefault();
    }

    engine.handleKeyUp(event);
  }

  function isInteractiveTouchTarget(target) {
    return Boolean(
      target &&
        typeof target.closest === 'function' &&
        target.closest('button, a, input, select, textarea, dialog')
    );
  }

  function resetTouchTracking() {
    activeTouchPointers.clear();
    holdBlockedUntilTouchesEnd = false;
  }

  function handlePointerDown(event) {
    if (event.pointerType !== 'touch' || isAnyDialogOpen()) {
      return;
    }

    if (isInteractiveTouchTarget(event.target)) {
      return;
    }

    if (!touchHints) {
      touchHints = true;
      renderState(engine.getState());
    }

    // Suppress scrolling, zooming, and synthetic clicks while timing by touch.
    if (event.cancelable) {
      event.preventDefault();
    }

    activeTouchPointers.add(event.pointerId);

    if (engine.getState() === TimerState.RUNNING) {
      holdBlockedUntilTouchesEnd = true;
      engine.handleStop();
      return;
    }

    if (holdBlockedUntilTouchesEnd) {
      return;
    }

    if (activeTouchPointers.size >= 2) {
      engine.handleHoldStart();
    }
  }

  function handlePointerUp(event) {
    if (event.pointerType !== 'touch' || !activeTouchPointers.delete(event.pointerId)) {
      return;
    }

    if (activeTouchPointers.size === 0) {
      holdBlockedUntilTouchesEnd = false;
      return;
    }

    if (holdBlockedUntilTouchesEnd) {
      return;
    }

    const state = engine.getState();
    if ((state === TimerState.READY || state === TimerState.ARMED) && activeTouchPointers.size < 2) {
      // Require all fingers to lift before another hold can begin.
      holdBlockedUntilTouchesEnd = true;
      engine.handleHoldEnd();
    }
  }

  function handlePointerCancel(event) {
    if (event.pointerType !== 'touch' || !activeTouchPointers.delete(event.pointerId)) {
      return;
    }

    const state = engine.getState();
    if (state === TimerState.READY || state === TimerState.ARMED) {
      holdBlockedUntilTouchesEnd = activeTouchPointers.size > 0;
      engine.cancelPending();
    }

    if (activeTouchPointers.size === 0) {
      holdBlockedUntilTouchesEnd = false;
    }
  }

  function handleContextMenu(event) {
    if (isAnyDialogOpen() || isInteractiveTouchTarget(event.target)) {
      return;
    }

    // Long-pressing the timer on a phone should not open a context menu.
    event.preventDefault();
  }

  function openAboutDialog() {
    cancelPendingHold();

    if (aboutCloseTimerId !== null) {
      window.clearTimeout(aboutCloseTimerId);
      aboutCloseTimerId = null;
    }

    if (!aboutDialog.open) {
      root.classList.add('is-dialog-open');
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
    root.classList.remove('is-dialog-open');
    if (aboutCloseTimerId !== null) {
      window.clearTimeout(aboutCloseTimerId);
      aboutCloseTimerId = null;
    }
    aboutButton.focus();
  }

  function openScoresDialog() {
    cancelPendingHold();

    if (scoresCloseTimerId !== null) {
      window.clearTimeout(scoresCloseTimerId);
      scoresCloseTimerId = null;
    }

    if (!scoresDialog.open) {
      // Reuse the live scores card so stats and results stay in sync.
      scoresDialogContent.append(scoresPanelCard);
      root.classList.add('is-dialog-open');
      scoresDialog.showModal();
      // Force the initial hidden style to apply before transitioning in.
      void scoresDialog.offsetWidth;
    }

    scoresDialog.classList.add('is-open');
  }

  function closeScoresDialog() {
    if (
      !scoresDialog.open ||
      !scoresDialog.classList.contains('is-open') ||
      scoresCloseTimerId !== null
    ) {
      return;
    }

    scoresDialog.classList.remove('is-open');
    scoresCloseTimerId = window.setTimeout(() => {
      scoresCloseTimerId = null;
      if (!scoresDialog.classList.contains('is-open')) {
        scoresDialog.close();
      }
    }, 185);
  }

  function handleScoresCancel(event) {
    // Intercept Escape so the dialog can animate out before closing.
    event.preventDefault();
    closeScoresDialog();
  }

  function handleScoresBackdropClick(event) {
    // Clicks on the backdrop target the dialog element itself.
    if (event.target === scoresDialog) {
      closeScoresDialog();
    }
  }

  function handleScoresDialogClose() {
    scoresDialog.classList.remove('is-open');
    root.classList.remove('is-dialog-open');
    if (scoresCloseTimerId !== null) {
      window.clearTimeout(scoresCloseTimerId);
      scoresCloseTimerId = null;
    }
    scoresPanel.append(scoresPanelCard);
    scoresButton.focus();
  }

  /** A key or touch released outside the window never fires an end event, so cancel holds. */
  function cancelPendingHold() {
    engine.cancelPending();
    resetTouchTracking();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      cancelPendingHold();
    }
  }

  // Initial paint, then listen for global keyboard and focus events.
  renderState(engine.getState());
  renderTime();
  renderScores();

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('pointerdown', handlePointerDown);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
  window.addEventListener('blur', cancelPendingHold);
  window.addEventListener('pagehide', () => engine.dispose());
  document.addEventListener('visibilitychange', handleVisibilityChange);
  root.addEventListener('contextmenu', handleContextMenu);

  aboutButton.addEventListener('click', openAboutDialog);
  aboutClose.addEventListener('click', closeAboutDialog);
  aboutDialog.addEventListener('cancel', handleAboutCancel);
  aboutDialog.addEventListener('click', handleAboutBackdropClick);
  aboutDialog.addEventListener('close', handleAboutDialogClose);

  scoresButton.addEventListener('click', openScoresDialog);
  resetButton.addEventListener('click', resetScores);
  scoreList.addEventListener('click', handleScoreListClick);
  scoresDialogClose.addEventListener('click', closeScoresDialog);
  scoresDialog.addEventListener('cancel', handleScoresCancel);
  scoresDialog.addEventListener('click', handleScoresBackdropClick);
  scoresDialog.addEventListener('close', handleScoresDialogClose);
})();
