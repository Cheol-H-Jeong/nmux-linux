'use strict';
// Guards for the fixed-width optional right-side columns (user request): on a
// monitor wider than the fixed 16:9 core, fill the slack with N FIXED-WIDTH shell
// columns that snap in/out in whole units so the four core panes never reflow.
//
// The core is CANONICAL_MIN_WIDTH = 189 (sidebar 26 + main 120 + status 40 + 3
// borders). Each optional column costs SUB_COL_COST = SUB_COL_WIDTH(90) + 1 border
// = 91. subColumnCount() reports how many whole columns fit in the slack;
// pinnedWindowWidth() reports the window width that holds exactly those columns
// (the sub-column remainder is left as blank margin, never a ragged pane).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { subColumnCount, pinnedWindowWidth } = require('../bin/nmux-linux');

const CORE = 189;
const COST = 91;   // SUB_COL_WIDTH(90) + 1 border

test('no columns until the screen exceeds the core by a full column', () => {
  assert.equal(subColumnCount(0), 0);
  assert.equal(subColumnCount(179), 0);   // narrower than core (user's terminal)
  assert.equal(subColumnCount(CORE), 0);   // exactly the core
  assert.equal(subColumnCount(CORE + COST - 1), 0); // one cell short of a column
});

test('columns snap in one whole unit at a time', () => {
  assert.equal(subColumnCount(CORE + COST), 1);       // exactly one column
  assert.equal(subColumnCount(CORE + COST + 59), 1);  // partial second → still 1
  assert.equal(subColumnCount(CORE + 2 * COST), 2);
  assert.equal(subColumnCount(CORE + 3 * COST + 40), 3); // ultrawide, remainder blank
});

test('typical wide monitors get columns', () => {
  assert.equal(subColumnCount(250), 0);   // slack 61 < one 90-wide column
  assert.equal(subColumnCount(311), 1);   // ~1440p-ish → one wide column
  assert.equal(subColumnCount(378), 2);   // 21:9 ultrawide → two wide columns
  assert.equal(subColumnCount(470), 3);   // very wide → three
});

test('pinnedWindowWidth = core + N whole columns (<= client, remainder blank)', () => {
  assert.equal(pinnedWindowWidth(179), CORE);            // narrow → just the core
  assert.equal(pinnedWindowWidth(CORE), CORE);
  assert.equal(pinnedWindowWidth(250), CORE);            // 250 -> 189, no wide column fits
  assert.equal(pinnedWindowWidth(300), CORE + COST);     // 300 -> 280, 20 blank
  assert.equal(pinnedWindowWidth(378), CORE + 2 * COST); // 378 -> 371, 7 blank
});

test('pinned width is idempotent (re-pinning an already-pinned width is a no-op)', () => {
  for (const w of [179, 189, 250, 300, 378, 500]) {
    const pinned = pinnedWindowWidth(w);
    assert.equal(pinnedWindowWidth(pinned), pinned, `re-pin ${w}->${pinned}`);
    assert.equal(subColumnCount(pinned), subColumnCount(w), `column count stable at ${w}`);
  }
});

test('garbage widths are safe', () => {
  assert.equal(subColumnCount(undefined), 0);
  assert.equal(subColumnCount(NaN), 0);
  assert.equal(subColumnCount(-100), 0);
  assert.equal(pinnedWindowWidth(undefined), CORE);
});
