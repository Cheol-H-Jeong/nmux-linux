'use strict';
// Regression guards for the "shattered window" family of bugs:
//   - a window renders with a 1-column sliver wedged mid-layout ("창이 깨져")
//   - the main coding/command pane collapses and is not visible ("명령창 안 보임")
//   - the sidebar is churned / mis-sized as a side effect
//
// Root cause: managed panes are identified only by pane_title's role suffix.
// A coding agent overwrites the main pane's title (its own terminal title) and a
// split/title race or clobber can strip a sub/bash pane's title, so both end up
// role-less (paneRoleOf === null). The layout code then (a) picked the FIRST
// role-less pane as "main" — order-dependent, so a sliver could win and the real
// command pane collapsed — and (b) never reaped the leftover role-less sliver, so
// it survived forever wedged between columns.
//
// Fix: pickMainPane() chooses the WIDEST role-less pane (always the real main),
// and orphanPanesToReap() flags only role-less *bare-shell slivers* for removal so
// a pane holding the user's work is never killed.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickMainPane, orphanPanesToReap } = require('../bin/nmux-linux');

// Mirrors the live broken window observed in the wild (window 4):
//   sidebar(26) | main(120, title clobbered by agent) | status | bash | ORPHAN(1) | sub
function brokenWindow() {
  return {
    panes: [
      { pid: '%1', title: 'nmux-linux-sidebar', isSidebar: true, width: 26, paneCmd: 'node' },
      { pid: '%2', title: 'π: Benchmark Status Report', isSidebar: false, width: 120, paneCmd: 'gjc' },
      { pid: '%3', title: 'proj-status', isSidebar: false, width: 38, paneCmd: 'node' },
      { pid: '%4', title: 'proj-bash', isSidebar: false, width: 38, paneCmd: 'bash' },
      { pid: '%5', title: '', isSidebar: false, width: 1, paneCmd: 'bash' }, // the orphan sliver
      { pid: '%6', title: 'proj-sub', isSidebar: false, width: 189, paneCmd: 'bash' },
    ],
  };
}

test('pickMainPane picks the real (widest) command pane, not a role-less sliver', () => {
  const main = pickMainPane(brokenWindow().panes);
  assert.equal(main.pid, '%2', 'agent-titled 120-wide pane is the main, not the 1-wide orphan');
});

test('pickMainPane is order-independent (sliver first must not win)', () => {
  const w = brokenWindow();
  w.panes.reverse(); // orphan now precedes the real main
  assert.equal(pickMainPane(w.panes).pid, '%2');
});

test('pickMainPane honors an explicit -main title when present', () => {
  const panes = [
    { pid: '%1', title: 'nmux-linux-sidebar', isSidebar: true, width: 26 },
    { pid: '%2', title: 'proj-main', isSidebar: false, width: 80 },
    { pid: '%3', title: 'x', isSidebar: false, width: 999 }, // wider but role-less
  ];
  assert.equal(pickMainPane(panes).pid, '%2');
});

test('orphanPanesToReap flags the role-less bare-shell sliver only', () => {
  assert.deepEqual(orphanPanesToReap(brokenWindow()), ['%5']);
});

test('orphanPanesToReap never touches sidebar/main/status/bash/sub', () => {
  const ids = orphanPanesToReap(brokenWindow());
  for (const keep of ['%1', '%2', '%3', '%4', '%6']) {
    assert.ok(!ids.includes(keep), `${keep} must be preserved`);
  }
});

test('a healthy window yields nothing to reap', () => {
  const healthy = {
    panes: [
      { pid: '%1', title: 'nmux-linux-sidebar', isSidebar: true, width: 26, paneCmd: 'node' },
      { pid: '%2', title: 'π: coding', isSidebar: false, width: 120, paneCmd: 'gjc' },
      { pid: '%3', title: 'proj-status', isSidebar: false, width: 40, paneCmd: 'node' },
      { pid: '%4', title: 'proj-bash', isSidebar: false, width: 40, paneCmd: 'bash' },
      { pid: '%5', title: 'proj-sub', isSidebar: false, width: 189, paneCmd: 'bash' },
    ],
  };
  assert.deepEqual(orphanPanesToReap(healthy), []);
});

test('a wide role-less pane (real work, not a sliver) is preserved, not reaped', () => {
  const w = brokenWindow();
  w.panes[4].width = 60; // orphan-titled but full column — could be user work
  assert.deepEqual(orphanPanesToReap(w), [], 'only collapsed slivers are reaped');
});

test('a role-less sliver running a real program (not a shell) is preserved', () => {
  const w = brokenWindow();
  w.panes[4].paneCmd = 'python'; // narrow but running something — keep it
  assert.deepEqual(orphanPanesToReap(w), []);
});

test('degenerate/empty windows are safe', () => {
  assert.deepEqual(orphanPanesToReap(null), []);
  assert.deepEqual(orphanPanesToReap({ panes: [] }), []);
  assert.deepEqual(orphanPanesToReap({ panes: [{ pid: '%1', isSidebar: true, width: 26 }] }), []);
});
