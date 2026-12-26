# Cube Timer

A keyboard-driven speedcubing timer built with static HTML, CSS, and JavaScript. The built `index.html` is fully self-contained: no build step or network is needed to run it, and it works when opened directly, served over HTTP, or loaded in a preview pane that only reads `index.html`.

> **Note:** This is just a pure vibe-coding project. But if you're willing to submit a PR, I would really appreciate it. If this little tool really helped you, give it a star, please.

## Run

Recommended first, from easiest to most hands-on:

1. **Use the hosted GitHub Pages site (recommended):** open [https://yumishenlan113543.github.io/cube-timer/](https://yumishenlan113543.github.io/cube-timer/) in any modern browser. Nothing to install.
2. **Open `index.html` directly (offline):** download or clone the repo and open `index.html` in a modern browser. The page is fully self-contained.
3. **Serve locally (for development):** serve the folder over HTTP to preview local changes:
   ```sh
   python3 -m http.server 8000
   # then visit http://localhost:8000
   ```

## Controls

| State | Display | What happens |
| --- | --- | --- |
| Normal (`idle`) | Black | Shows `0.000`, a stopped result, or the running time. |
| Ready (`ready`) | Red | Press and hold **Space** to prepare a fresh attempt. |
| Armed (`armed`) | Green | After holding for 1 second the readout turns green. |
| Running (`running`) | Black | Release **Space** while green to start timing. |

- Releasing **Space** while the readout is still red cancels the attempt.
- Pressing any key (including **Space**) while running stops the clock and leaves the final result in black. Below the readout, the signed difference from the session's overall average before that attempt is shown, in green when faster and red when slower. When a result beats the previous fastest time, a large green **Fastest!** banner appears above the readout until the next attempt or score reset. Both callouts animate away when an attempt enters its ready state and return if the attempt is cancelled.
- The readout always shows total seconds with exactly three decimal places (`0.000`). Values are truncated to whole milliseconds so the display never shows a time the stopwatch has not reached yet.
- Losing window focus during a hold cancels it, since the matching key release may never arrive.
- Press **R** on a desktop keyboard while the timer is idle to reset all scores (same as the **Reset** button).
- Press the **About** button in the header to open this README in a dialog. Close it with the close button, the backdrop, or **Escape**.
- The **GitHub** button in the header opens the source repository in a new tab.

### Scores and stats

The floating panel on the left keeps every stopped result in the session (scrolling when the list grows) and tracks the session's slowest and fastest times, overall average, mo3 (mean of the latest 3), and ao5 / ao12 (trimmed averages of the latest 5 and 12 results). When the latest result changes a stat, the seconds difference is shown next to it (for example `35.000 (-5)`), in green when the time improves and red when it worsens. The panel fades aside and the timer recenters while an attempt is running, then the panel returns when the timer stops. On phones the inline panel is hidden and a **Scores** button in the header opens the same scores and stats in a dialog.

Each result has a **DNF** button to mark or unmark it as "Did Not Finish". A DNF is treated as the worst result in an average: the overall average and mo3 are unavailable (`--`) if any of their results is a DNF, while ao5 and ao12 drop one DNF as the worst result and become unavailable when a window contains two or more DNFs. DNFs are ignored when computing the slowest and fastest times. The **Reset** button in the Results header clears all recorded results and stats.

### On a phone

If running on a phone, use two fingers to long-press the screen instead of long-pressing the spacebar:

- Place two fingers on the screen and hold until the readout turns green, then lift them to start the timer.
- Lifting a finger while the readout is red cancels the attempt.
- While running, touch the screen to stop the clock.

The on-screen hints switch to these touch instructions automatically on touch-first devices, and Space key events are ignored there so only the two-finger gesture controls the timer.

## Project structure

```
index.html              Generated, self-contained entry point (open this)
src/index.html          Editable HTML shell with injection markers
src/styles.css          Design tokens, layout, and state colors
src/js/time-format.js   Millisecond truncation and "seconds.mmm" formatting
src/js/score-stats.js   Slowest/fastest, overall average, mo3, ao5, and ao12 calculations (with DNF handling)
src/js/timer-engine.js  DOM-free state machine and stopwatch (injectable clock)
src/js/app.js           DOM binding, rAF readout loop, keyboard/touch/focus listeners
scripts/build.mjs       Inlines src/styles.css, the scripts, and README.md into index.html
tests/                  Node test suites for formatting, stats, engine, and build output
```

All CSS and JavaScript are inlined into `index.html` by `scripts/build.mjs`. The classic scripts share a small `CubeTimer` namespace and run in order, so no bundler or module loader is required. Keeping logic in `src/js/` preserves clear module boundaries and lets the engine be tested without a DOM.

## Develop and test

Requires Node.js 18 or newer, only for building and running tests:

```sh
npm run build   # regenerate index.html after editing anything in src/
npm test        # or: node --test
```

The test suite also checks that `index.html` matches the current `src/` sources and has no external asset dependencies.
