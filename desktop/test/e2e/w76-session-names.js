const { execFileSync } = require('node:child_process');

module.exports = (step, T) => {
  const { assert } = T;
  const onScreen = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].every((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`;
  const innerIds = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length).map((e) => e.innerText).join('\\n').match(/\\bchat\\d+\\b/gi) || []`;
  const PLAN = { type: 'approval', kind: 'implement', title: 'Build plan version 1: 1 change', why: 'Nothing is built before you approve the plan', scope: 'main issue',
    what_will_happen: ['The session makes the 1 change of the plan'], what_else_changes: [], after_approve_you_will_be_asked: ['Commit the changes'],
    exact: { plan_version: 1, areas: [{ change: 'Reminder reads the current technician', why: 'The saved copy goes stale', also: 'none' }] } };

  async function withSessions(run) {
    const { fx, fs, path } = T, files = ['group.json', 'inbox.jsonl'], keep = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(fx.g, f), 'utf8')]));
    const statesFile = path.join(fx.hcDir, 'states.json'), statesWere = fs.readFileSync(statesFile, 'utf8'), j = JSON.parse(keep['group.json']);
    const scripts = path.join(process.env.CLAUDE_GROUP_SKILL || path.join(__dirname, '../../../skill'), 'scripts');
    const py = (code, ...args) => execFileSync('python3', ['-c', `import sys, json; from pathlib import Path; sys.path.insert(0, sys.argv[1]); g = Path(sys.argv[2])\n${code}`, scripts, fx.g, ...args], { env: process.env, encoding: 'utf8' }).trim();
    const hand = (n) => path.join(fx.g, 'docs', 'handoffs', `${n}.md`), goal = (n) => path.join(fx.g, 'docs', 'goals', `${n}.md`);
    const typed = (n, step, label, more = {}) => ({ role: 'helper', helper: true, model: 'opus', effort: 'medium', label, step, handoff: hand(n), ...more });
    const checks = (done, total) => `# Goal\n**By the end:** the reminder names the right technician\n**How we'll know:**\n${Array.from({ length: total }, (_, i) => `- [${i < done ? 'x' : ' '}] check ${i + 1}`).join('\n')}\n`;
    const made = [];
    try {
      fs.writeFileSync(path.join(fx.g, 'group.json'), JSON.stringify({ ...j, front: 'ai_sloth', agents: { ...j.agents,
        chat1: typed('chat1', 'implement', 'Busy Beaver'), chat2: typed('chat2', 'brainstorm', 'Megamind'), chat3: typed('chat3', 'plan', 'Blueprint', { after: hand('chat4') }),
        chat4: typed('chat4', 'research', 'Bookworm'), chat5: typed('chat5', 'identify', 'Gumshoe', { ended: '2026-12-16T08:00:00Z' }) },
      cwd: { ...j.cwd, chat2: j.cwd.coordinator, chat3: j.cwd.coordinator, chat4: j.cwd.coordinator }, sessions: { ...j.sessions, chat2: 's2', chat3: 's3', chat4: 's4' } }));
      T.states({ chat1: 'idle', chat2: 'idle', chat3: 'working', chat4: 'idle' });
      for (const [n, done, total] of [['chat3', 2, 5], ['chat4', 4, 4]]) { fs.mkdirSync(path.dirname(goal(n)), { recursive: true }); fs.writeFileSync(goal(n), checks(done, total)); made.push(goal(n)); }
      for (const n of ['chat2', 'chat4']) {
        fs.mkdirSync(path.dirname(hand(n)), { recursive: true });
        fs.writeFileSync(hand(n), '# Handoff\n');
        made.push(hand(n));
        fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: '2026-12-16T09:05:00Z', from: n, kind: 'handoff', file: hand(n), doc: `handoffs-${n}`, label: n })}\n`);
      }
      fs.writeFileSync(path.join(fx.root, 'plan-card.json'), JSON.stringify(PLAN));
      const card = JSON.parse(py('import cards\nprint(json.dumps(cards.new(g, json.load(open(sys.argv[3])), by="chat1")))', path.join(fx.root, 'plan-card.json')));
      made.push(...fs.readdirSync(path.join(fx.g, 'cards')).filter((f) => f.startsWith(`${card.id}.`)).map((f) => path.join(fx.g, 'cards', f)));
      const docs = JSON.parse(py(`import task_docs
print(json.dumps([task_docs.add(g, "agent:chat2", "Ideas for the reminder", "# Ideas\\n\\nAsk the office first.\\n")[0]["slug"],
                  task_docs.add(g, "agent:chat5", "Why the reminder named the creator", "# Root cause\\n\\nThe saved copy.\\n")[0]["slug"]]))`));
      made.push(...docs.map((s) => path.join(fx.g, 'docs', `${s}.md`)));
      await T.js(`setLayout({ ...S.layout, activity: 'chat', sideOpen: true }); showChat(); return readTeam()`);
      await T.openSession('chat1');
      await run(docs);
    } finally {
      py(`import db\nc = db.task_db(g)\nc.execute("DELETE FROM docs WHERE title IN ('Ideas for the reminder', 'Why the reminder named the creator')")\nc.commit()`);
      for (const [f, v] of Object.entries(keep)) fs.writeFileSync(path.join(fx.g, f), v);
      for (const f of made) fs.rmSync(f, { force: true });
      fs.writeFileSync(statesFile, statesWere);
      await T.js(`for (const k of ['sessions']) if (Layout.groupOf(S.layout, k)) await closeTab(k, Layout.groupOf(S.layout, k).id); TD.key = ''; await refreshTaskDocs(); return readTeam()`);
    }
  }

  step('W76 Sessions side bar as drawn: Needs you, Ready to review, Working, Done; a badge says what waits for you or that a handoff is ready, goal checks read "2 of 5"; the close X shows only on hover or focus', async () => withSessions(async () => {
    await T.until('the four groups, as drawn', `[...document.querySelectorAll('#grp-chats [data-session-group]')].map((x) => x.textContent).join('|') === 'Needs you|Ready to review|Working|Done'`, 15000);
    await T.until('the plan card counted for its session', `document.querySelector('#grp-chats [data-chat="chat1"] [data-why]')?.textContent === 'plan card'`, 10000);
    const row = (n) => `[...document.querySelector('#grp-chats [data-chat="${n}"]').children].filter((e) => e.getClientRects().length).map((e) => e.textContent)`;
    assert.deepEqual(await T.js(`return [${row('chat1')}, ${row('chat2')}, ${row('chat3')}, ${row('chat4')}]`),
      [['build', 'Busy Beaver', 'plan card'], ['lightbulb', 'Megamind', 'handoff'], ['checklist', 'Blueprint', '2 of 5'], ['travel_explore', 'Bookworm', '4 of 4']],
      'each row: the type icon, the name, then why it is in its group; no close X until pointed at');
    assert.ok(await T.js(`return ${onScreen('#grp-chats [data-chat]')}`), 'every row on screen');
    await T.shot('w76-sidebar-groups');
    const { x, y } = await T.js(`const r = document.querySelector('#grp-chats [data-chat="chat3"]').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) }`);
    T.wc.sendInputEvent({ type: 'mouseMove', x, y });
    await T.until('the pointed row shows its close X, on screen', `${onScreen('#grp-chats [data-end="chat3"]')} && document.querySelector('#grp-chats [data-end="chat3"]').getClientRects().length === 1`);
    await T.shot('w76-sidebar-hover');
    T.wc.sendInputEvent({ type: 'mouseMove', x: 900, y: 400 });
  }));

  step('W76 a session is named, never chat1: Docs\' made-by (an ended session too), the Sessions board and the Brainstorm start dialog\'s name', async () => withSessions(async ([ideas]) => {
    await T.openTab('notes');
    await T.js(`TD.key = ''; await refreshTaskDocs(); return 1`);
    await T.until('the docs made by Megamind and by the ended Gumshoe', `/Ideas for the reminder\\nMegamind · [\\s\\S]*Why the reminder named the creator\\nGumshoe · /.test(document.querySelector('#side-scroll').innerText)`, 15000);
    assert.deepEqual(await T.js(`return ${innerIds('#side-scroll')}`), [], 'no inner session id in the Docs side bar');
    await T.js(`openDoc('${ideas}'); return 1`);
    await T.until('the doc open', `Tabs.active()?.key === 'taskdoc:${ideas}'`, 10000);
    assert.deepEqual(await T.js(`return ${innerIds('#side-scroll, .egroup.focus')}`), [], 'no inner session id on the open doc');
    await T.shot('w76-docs-made-by');
    await T.openTab('chat');
    await T.click('#chat-board');
    await T.until('a card per running session', `Tabs.active()?.key === 'sessions' && !!document.querySelector('[data-session="chat4"]')`, 10000);
    assert.deepEqual(await T.js(`return ${innerIds('.egroup.focus')}`), [], 'no inner session id on the Sessions board');
    await T.click('#chat-new');
    await T.until('the start dialog', `!!document.querySelector('[data-scm-dialog="chat-new"]')`, 10000);
    await T.click('[data-scm-dialog="chat-new"] #chat-new-type');
    await T.until('the Type menu', `!!document.querySelector('[role=menu] [data-value="brainstorm"]')`, 10000);
    await T.click('[role=menu] [data-value="brainstorm"]');
    const names = JSON.parse(T.fs.readFileSync(T.path.join(__dirname, '../../../skill/steps/brainstorm.json'), 'utf8')).names;
    await T.until('the Name field shows a Brainstorm name no session of the task has used', `${JSON.stringify(names.filter((n) => n !== 'Megamind'))}.includes(document.querySelector('#chat-new-name').placeholder)`, 10000);
    await T.shot('w76-start-dialog-name');
    await T.js(`[...document.querySelectorAll('[data-scm-dialog="chat-new"] button')].find((b) => b.textContent.trim() === 'Cancel').click()`);
    await T.until('the dialog closed', `!document.querySelector('[data-scm-dialog="chat-new"]')`);
  }));
};
