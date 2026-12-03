'use strict';
// Regression guards for the locked nmux frame. nmux-linux owns the
// sidebar/main/status/bash geometry, so border drags must never resize panes.
// Mouse stays on for sidebar/status click routing; only drag-to-resize is
// swallowed inside the nmux session.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const nmux = require('../bin/nmux-linux');

const SRC = fs.readFileSync(
  path.join(__dirname, '..', 'bin', 'nmux-linux'), 'utf8');

test('node interpreter is invoked by absolute path for tmux commands (#9/#11)', () => {
  assert.match(SRC, /const NODE_BIN = process\.execPath;/,
    'NODE_BIN must be derived from process.execPath');
  assert.match(SRC, /const NMUX_RUN = `\$\{NODE_BIN\} \$\{NMUX_BIN\}`;/,
    'NMUX_RUN must prefix the script with the node interpreter');
});

test('nmux keeps mouse on and snaps the core frame back after a border drag', () => {
  assert.match(SRC, /set-option -t \$\{session\} mouse on/,
    'tmux mouse mode must stay on so sidebar/status clicks route');
  assert.match(SRC, /bind-key -T root MouseDragEnd1Border if-shell[^\n]*repin-core/,
    'border-drag release must repin the core frame so it cannot be resized out of shape');
  assert.match(SRC, /bind-key -T root MouseDown1Pane if-shell[^\n]*nmux-linux-sidebar/,
    'sidebar clicks must route to the click handler');
});


test('the new-project popup execs node by absolute path (#10)', () => {
  // The display-popup -E shell also runs with the minimal PATH, so the
  // submit `exec` must not rely on the env-node shebang either.
  assert.match(SRC,
    /exec \$\{shQuote\(NODE_BIN\)\} \$\{shQuote\(NMUX_BIN\)\} open/,
    'new-project popup must exec node by absolute path');
});

test('resize repair stays hook-based, not mouse-drag based', () => {
  assert.match(SRC, /set-hook -g client-attached/,
    'client attach must still repair layout drift');
  assert.match(SRC, /set-hook -g client-resized/,
    'client resize must still repair layout drift');
  assert.match(SRC, /set-hook -g window-resized/,
    'window resize must still repair layout drift');
  assert.match(SRC, /bind-key -T root MouseDragEnd1Border if-shell[^\n]*repin-core/,
    'border-drag release must repin the core frame instead of leaving it resized');
  assert.doesNotMatch(SRC, /set-hook -g after-resize-pane/,
    'after-resize-pane must not be hooked (it storms from fix-layout resizes)');
});

test('watcher classifies gjc as an active coding agent (#23)', () => {
  assert.equal(nmux.looksLikeAgent('gjc'), true);
  assert.equal(nmux.looksLikeAgent('/home/cheol/.local/bin/gjc --resume abc'), true);
  assert.equal(nmux.agentNameFromCmdline('gjc --resume abc'), 'gjc');
  assert.equal(nmux.looksLikeAgent('/home/cheol/.local/bin/gjc.real-contextguard --resume abc'), true);
  assert.equal(nmux.agentNameFromCmdline('/home/cheol/.local/bin/gjc.real-contextguard --resume abc'), 'gjc');
  assert.equal(nmux.looksLikeAgent('bun /home/cheol/.local/bin/gjc resume'), true);
  assert.equal(nmux.agentNameFromCmdline('bun /home/cheol/.local/bin/gjc resume'), 'gjc');
});

test('watcher classifies supported coding agents, not only gjc', () => {
  for (const [cmdline, name] of [
    ['claude --resume abc', 'claude'],
    ['/usr/local/bin/codex exec task', 'codex'],
    ['omx resume xyz', 'omx'],
    ['gemini -p prompt', 'gemini'],
    ['aider --model foo', 'aider'],
    ['continue --help', 'continue'],
    ['cursor --wait .', 'cursor'],
  ]) {
    assert.equal(nmux.looksLikeAgent(cmdline), true, `${cmdline} should be recognized`);
    assert.equal(nmux.agentNameFromCmdline(cmdline), name);
  }
});

test('Munocode publishes authoritative running, pending, completed, and idle states', () => {
  assert.match(SRC, /source === 'munocode'/);
  assert.match(SRC, /hasFreshAuthoritativeStatus\(target\)/);
  assert.match(SRC, /@nmuxlinux_status_source_at/);
  assert.equal(nmux.statusKoreanLabel('running'), '개발 중(running)');
  assert.equal(nmux.statusKoreanLabel('pending'), '작업 대기(pending)');
  assert.equal(nmux.statusKoreanLabel('done'), '완료(done)');
  assert.equal(nmux.statusKoreanLabel('idle'), '대기(idle)');
});

test('Munocode authoritative leases aggregate running over pending over done over idle', () => {
  assert.deepEqual(
    Object.entries({ idle: 0, done: 1, pending: 2, running: 3 }).map(([status, rank]) => [status, rank]),
    [['idle', 0], ['done', 1], ['pending', 2], ['running', 3]],
  );
  assert.match(SRC, /if \(at < previousAt\) return;/, 'out-of-order publications must be rejected per instance');
  assert.match(SRC, /toString\('base64url'\)/, 'project and instance keys must be collision-free');
  assert.match(SRC, /AUTHORITATIVE_FUTURE_SKEW_MS/, 'future timestamps must be bounded');
  assert.match(SRC, /clearAuthoritativeWindowSource\(target/, 'non-Munocode writes must clear stale provenance');
});

test('status source selection follows the active main-pane agent', () => {
  const gjc = { source: 'gjc · k-pol', tasks: [{ subject: 'old gjc command' }], mtime: 100 };
  const codex = { source: 'codex · 2026-07-19T10:18:37', tasks: [{ subject: 'current codex plan' }], mtime: 90 };
  const todo = { source: 'TODO.md', tasks: [{ subject: 'fallback' }], mtime: 200 };

  assert.equal(nmux.chooseTaskSource('codex', gjc, [codex, todo]), codex);
  assert.equal(nmux.chooseTaskSource('gjc', gjc, [codex]), gjc);
  assert.equal(nmux.chooseTaskSource('', gjc, [codex]), gjc);
});

test('status source selection falls back to freshest non-gjc source when active source is absent', () => {
  const gjc = { source: 'gjc · k-pol', tasks: [{ subject: 'old gjc command' }], mtime: 100 };
  const claude = { source: 'Claude · abc123', tasks: [{ subject: 'claude task' }], mtime: 120 };
  const todo = { source: 'TODO.md', tasks: [{ subject: 'fallback' }], mtime: 90 };

  assert.equal(nmux.chooseTaskSource('codex', gjc, [claude, todo]), claude);
});

test('watcher samples CPU as fallback after visible screen evidence', () => {
  const cpuLoop = SRC.indexOf('CPU is only a fallback signal');
  const terminalGate = SRC.indexOf('const terminalIdle = agentTerminalIdleScreenInWindow');
  const cpuFallback = SRC.indexOf('if (!active && cpuActive && !hasGjcAgent)');
  assert.ok(cpuLoop >= 0, 'CPU activity block must be present');
  assert.ok(terminalGate > cpuLoop, 'terminal-idle evidence must be computed after CPU sampling');
  assert.ok(cpuFallback > terminalGate, 'CPU must only become active after terminal-idle early exit');
  assert.match(SRC, /if \(!active && cpuActive && !hasGjcAgent\)/,
    'GJC prompt-redraw CPU must not be a running signal');
});

test('gjc active tool box overrides visible prompt-ready input', () => {
  const screen = `╭─── gjc v0.4.3 · GJC forge ─╮\n\n┌─── ⏳ Bash ─────────────────────────────────┐\n│ $ long-running benchmark command             │\n│ ⟦Timeout: 3600s⟧                             │\n└──────────────────────────────────────────────┘\n\n┌────────────────────────────┐\n│ > Type your message...     │\n└────────────────────────────┘`;
  assert.equal(nmux.isGjcBusyText(screen), true);
  assert.equal(nmux.isGjcPromptReadyText(screen), false);
});

test('gjc wait-macrotask screen is active even with the input prompt visible', () => {
  const screen = `gajae

Analyzing async void impact on followUp timing

✔ Edit: 🟦 /tmp/test.ts:547

⠼ Wait macrotask ⟦esc⟧

  Todos
  └ II. Implementation
  └ ☐ Persist blocked dispatch intents

⬢ GPT-5.5 · ◕ high · 71.6% / 📁 ~/projects/code_agent_analysis
╭────────────────────────────────────────────────────╮
│ > Type your message... Shift+Enter/Ctrl+J: New line │
╰────────────────────────────────────────────────────╯`;

  assert.equal(nmux.isGjcBusyText(screen), true);
  assert.equal(nmux.isGjcPromptReadyText(screen), false);
  assert.equal(nmux.isAgentActiveScreenText(screen), true);
});

test('agent terminal-idle screens are not active evidence', () => {
  const promptReady = `╭─── gjc v0.4.3 · GJC forge ─╮

작업 끝.

┌────────────────────────────┐
│ > Type your message...     │
└────────────────────────────┘`;
  assert.equal(nmux.isAgentTerminalIdleScreenText(promptReady), true);
  assert.equal(nmux.isAgentActiveScreenText(promptReady), false);

  const codexBlocked = `› Implement {feature}

  gpt-5.5 high · ~/projects/crazy_glm · Main [default]  Goal blocked (/goal resume)`;
  assert.equal(nmux.isAgentTerminalIdleScreenText(codexBlocked), true);
  assert.equal(nmux.isAgentActiveScreenText(codexBlocked), false);
});

test('watcher remembers terminal-idle evidence across capture flicker', () => {
  assert.match(SRC, /prevTerminalIdle = new Map\(\)/, 'watcher must track terminal-idle evidence');
  assert.match(SRC, /terminalIdleSticky = terminalIdle \|\| \(now - \(prevTerminalIdle\.get\(wid\) \|\| 0\) < 30000\)/,
    'terminal-idle evidence must survive short capture misses');
  assert.match(SRC, /if \(visibleActive \|\| hasWorkload\) prevTerminalIdle\.delete\(wid\)/,
    'real active evidence must clear terminal-idle stickiness');
});

test('watcher treats agent child workloads as running evidence', () => {
  assert.equal(nmux.isLikelyAgentWorkload('python3 bench/aa_official/run_repeats.py run-missing --combo omo_glm52'), true);
  assert.equal(nmux.isLikelyAgentWorkload('/home/me/.local/bin/harbor run --dataset terminal-bench'), true);
  assert.equal(nmux.isLikelyAgentWorkload('docker compose --project-name task-env up'), true);
  assert.equal(nmux.isLikelyAgentWorkload('/usr/bin/python3 -u /tmp/gjc-python-runner/runner-abc.py'), false);
  assert.equal(nmux.isLikelyAgentWorkload('/path/chrome-linux64/chrome --type=renderer'), false);
  assert.equal(nmux.isLikelyAgentWorkload('python3 -u -c import time; print("scenario-report monitor armed")'), false);
  assert.equal(nmux.isLikelyAgentWorkload('/home/cheol/Android/Sdk/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless -avd phoneagent_api35'), false);
  assert.equal(nmux.isLikelyAgentWorkload('adb -L tcp:5037 fork-server server --reply-fd 5'), false);
  assert.equal(nmux.isLikelyAgentWorkload('/usr/bin/python3 -'), false);
  assert.equal(nmux.isLikelyAgentWorkload('./gradlew :app:compileDebugKotlin --console=plain'), true);
});

test('gjc prompt-ready detection ignores idle status redraw but not active work', () => {
  assert.equal(nmux.isGjcPromptReadyText(`
 gajae
 작업 끝.
 ┌────────────────────────┐
 │ > Type your message... │
 └────────────────────────┘
`), true);

  assert.equal(nmux.isGjcPromptReadyText(`
 ⏳ Bash: $ sleep 180
 ┌────────────────────────┐
 │ > Type your message... │
 └────────────────────────┘
`), false);

  assert.equal(nmux.isGjcPromptReadyText(`
 ⠙ Read the bash-rejection test. ⟦esc⟧
 ┌────────────────────────┐
 │ > Type your message... │
 └────────────────────────┘
`), false);
});

test('gjc prompt-ready ignores stale active markers before latest forge banner', () => {
  const text = `
 ⠹ Auto-handoff… (esc to cancel)
 │ > Type your message... │

╭─── gjc v0.4.3 · GJC forge ─────────────────────╮
│ [ ⬢ Claude Opus 4.8 via Nomadamas ]            │
╰────────────────────────────────────────────────╯

 gajae
 I do not have any previous task to resume.
 ⬢ Opus 4.8 via Nomadamas · ◒ med / 📁 ~/projects/x ─ ◫ 11.1%/300K ⟲
┌────────────────────────┐
│ > Type your message... │
└────────────────────────┘
`;
  assert.equal(nmux.currentGjcScreenText(text).includes('Auto-handoff…'), false);
  assert.equal(nmux.isGjcPromptReadyText(text), true);
});
