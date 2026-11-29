// W-integration: the engine (stages branch) and the window (ui branch) together. A stand-in session calls the engine's
// real tools the way a Claude session does (its tool server, notepad_mcp.py, over standard input and output; the edit
// guard, cards.py gate; the stage and lint commands of group.sh), and the real window shows what they wrote and writes
// back what the user does, which the engine then acts on. Run alone: E2E_ONLY=w-integration electron --no-sandbox
// --ozone-platform=x11 test/e2e.js
module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const { execFileSync } = require('node:child_process');
  const SKILL = path.join(__dirname, '..', '..', '..', 'skill', 'scripts');
  const GS = path.join(SKILL, 'group.sh');
  const env = () => ({ ...process.env, SHARED_SPACE_ROOT: fx.root });
  const FILE = 'review/int.tsx';
  const GROUP = path.join(fx.g, 'group.json');
  let keptGroup = null;
  const json = (r) => JSON.parse(r.text);
  const gs = (...a) => execFileSync(GS, a, { env: env(), encoding: 'utf8' });
  const py = (code) => execFileSync('python3', ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(SKILL)})\n${code}`], { env: env(), encoding: 'utf8' }).trim();
  const comment = (id) => JSON.parse(gs('comment', fx.issue, 'list')).concat([]).find((c) => c.id === id)
    ?? fs.readFileSync(path.join(fx.g, 'comments.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c.id === id).at(-1);
  const guard = (kind, call) => JSON.parse(execFileSync('python3', [path.join(SKILL, 'cards.py'), 'gate', fx.g, fx.issue, GS, kind],
    { input: JSON.stringify(call), env: env(), encoding: 'utf8' }) || '{}').hookSpecificOutput?.permissionDecisionReason ?? '';
  const { commentCard: CARD, pressOnComment: press } = T;
  const wait = async (what, f) => { for (let i = 0; i < 100; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  let review, info;

  step('integration: a stand-in reviewer\'s add_comment (review and info) through its own tool server shows on the line in the window', async () => {
    keptGroup = fs.readFileSync(GROUP, 'utf8');
    fs.writeFileSync(GROUP, JSON.stringify({ ...JSON.parse(keptGroup), front: 'ai_sloth' }));
    fs.rmSync(path.join(fx.g, 'comments.jsonl'), { force: true });
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), "import { useEffect } from 'react';\nconst userName = 1;\nuseEffect(() => go());\nexport { userName };\n");
    review = json(tool('tester', 'add_comment', { file: FILE, line: 2, body: 'userName breaks the naming rule', severity: 'major', reviewer: 'thermos' }));
    info = json(tool('tester', 'add_comment', { file: FILE, line: 4, body: 'Exported for the tests only', kind: 'info' }));
    assert.deepEqual([review.by, review.blocking, info.blocking], ['reviewer:thermos', true, false]);
    await T.openTab('code');
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('review is listed', `!!document.querySelector('#grp-files .ft-dir[data-path="review"]')`, 10000);
    await T.click('#grp-files .ft-dir[data-path="review"]');
    await T.until('the file is listed', `!!document.querySelector('#grp-files .ft-file[data-path="${FILE}"]')`);
    await T.click(`#grp-files .ft-file[data-path="${FILE}"]`);
    await T.until('both comments show on their lines', `!!document.querySelector('${CARD(review.id)}') && !!document.querySelector('${CARD(info.id)}')`, 15000);
    await T.shot('wi-comments');
  });

  step('integration: the engine holds Review while the comment is open; the user\'s Resolve in the window lets it move on', async () => {
    py(`import stages, json\ng = ${JSON.stringify(fx.g)}\ns = stages.start(g)\nstages.save(g, {**s, "stage": 6})\nstages.sign(g, "review done")`);
    const held = py(`import stages\ng = ${JSON.stringify(fx.g)}\nprint(" ".join(stages.problems(stages.load(g), 6, 7, "reviewed", [], g)))`);
    assert.match(held, new RegExp(`blocking review comment is still open \\(${review.id}\\)`));
    await press(review.id, 'Resolve');
    await T.until('the composer', `!!document.querySelector('${CARD(review.id)} textarea[aria-label="How to fix (optional)"]')`);
    await press(review.id, 'Resolve');
    await wait('the window wrote the user\'s Resolve', () => comment(review.id)?.status === 'resolved');
    assert.equal(py(`import stages\ng = ${JSON.stringify(fx.g)}\nprint(stages.problems(stages.load(g), 6, 7, "reviewed", [], g))`), '[]');
  });

  step('integration: the agent\'s sign_stage shows on the step now: its Agent mark and the stage card say signed, with what it checked', async () => {
    const signed = tool('coordinator', 'sign_stage', { stage: 6, what: 'every finding fixed' });
    assert.equal(signed.error, false, signed.text);
    const mark = '#grp-steps [aria-current=step] [role=img][aria-label="Agent: signed"]';
    await T.until('the Agent mark of the step now is signed', `document.querySelector('${mark}')?.title === 'Signed off stage 6 (Review): every finding fixed'`, 10000);
    for (let i = 0; i < 2; i++) await T.js(`document.querySelector('#grp-steps [aria-current=step] > button').click()`);  // the first brings the chat back
    await T.until('the stage card\'s Agent badge says Signed', `[...document.querySelectorAll('#chat, #step-notes')].some((e) => /Agent:\\s*Signed/.test(e.textContent))`);
    await T.shot('wi-agent-signed');
    await T.js(`S.stepShown = null; paintStep()`);
  });

  step('integration: an agent\'s resolved_by_ai shows as an AI fix to accept; Accept in the window ends it for the engine', async () => {
    const k = json(tool('tester', 'add_comment', { file: FILE, line: 3, body: 'useEffect has no dependency list', severity: 'major', reviewer: 'thermos' }));
    const marked = json(tool('builder', 'mark_resolved_by_ai', { id: k.id, body: 'Added [] as its dependencies.' }));
    assert.equal(marked.status, 'resolved_by_ai');
    assert.equal(py(`import comments\nprint([c["id"] for c in comments.open_blocking(${JSON.stringify(fx.g)})])`), `['${k.id}']`, 'it still holds Review');
    await T.until('the window shows the comment', `[...document.querySelectorAll('${CARD(k.id)} button')].some((b) => b.textContent === 'Resolve')`, 15000);
    await press(k.id, 'Resolve');
    await T.until('the composer', `!!document.querySelector('${CARD(k.id)} textarea[aria-label="How to fix (optional)"]')`);
    await press(k.id, 'Resolve');
    await wait('accepted', () => comment(k.id)?.status === 'resolved');
    assert.equal(py(`import comments\nprint(comments.open_blocking(${JSON.stringify(fx.g)}))`), '[]');
  });

  step('integration: the window\'s Delete on an info comment is a "deleted" line the engine reads', async () => {
    await press(info.id, 'Delete');
    await wait('deleted', () => comment(info.id)?.status === 'deleted');
    assert.equal(JSON.parse(gs('comment', fx.issue, 'list')).some((c) => c.id === info.id), false, 'gone from the list, kept in the store');
  });

  step('integration: a code edit is refused outside Implementation and Revisions, and allowed to reach the approach cards in Revisions', async () => {
    const edit = { tool_name: 'Write', tool_input: { file_path: path.join(fx.repo, FILE), content: 'x' }, cwd: fx.repo };
    assert.match(guard('builder', edit), /stage 6 \(Review\)/);
    py(`import stages, json\ng = ${JSON.stringify(fx.g)}\ns = stages.load(g)\nstages.save(g, {**s, "stage": 5})`);
    assert.doesNotMatch(guard('builder', edit), /is at stage/);
  });

  step('integration: a lint rule with a stand-in ESLint becomes a blocking comment the window shows', async () => {
    const lintFile = JSON.parse(execFileSync('python3', [path.join(SKILL, 'rules.py'), 'show'], { env: env(), encoding: 'utf8' })).lint.file;
    fs.mkdirSync(path.dirname(lintFile), { recursive: true });
    fs.writeFileSync(lintFile, JSON.stringify({ version: 1, rules: [{ id: 'L1', words: "Don't use useEffect without dependencies", approved: 'test',
      enforce: { javascript: { linter: 'eslint', plugin: 'eslint-plugin-react-hooks', rule: 'react-hooks/exhaustive-deps' } } }] }));
    for (const p of ['eslint-plugin-react-hooks', '@typescript-eslint/parser']) {
      fs.mkdirSync(path.join(fx.repo, 'node_modules', p), { recursive: true });
      fs.writeFileSync(path.join(fx.repo, 'node_modules', p, 'package.json'), '{}');
    }
    const bin = path.join(fx.repo, 'node_modules', '.bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'eslint'), `#!/bin/sh\ncat >/dev/null\necho '[{"filePath": "x", "messages": [{"ruleId": "react-hooks/exhaustive-deps", "line": 3, "endLine": 3, "message": "React Hook useEffect has a missing dependency"}]}]'\n`, { mode: 0o755 });
    const out = JSON.parse(gs('comment', fx.issue, 'lint'));
    const lint = out.comments.find((c) => c.file === FILE);
    assert.ok(lint && lint.kind === 'lint' && lint.blocking && lint.rule === 'L1', JSON.stringify(out));
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the lint comment shows on line 3', `!!document.querySelector('${CARD(lint.id)}')`, 15000);
    fs.rmSync(path.join(fx.repo, 'node_modules'), { recursive: true, force: true });
    fs.rmSync(lintFile, { force: true });
  });

  step('integration: a doc the stand-in adds with add_doc appears in the window without a reload, and doc: and file links in chat are links', async () => {
    const d = json(tool('coordinator', 'add_doc', { title: 'Integration notes', text: '# Integration notes\n\nThe stages and the window agree.\n', summary: 'What the integration test found' }));
    await T.openTab('notes');
    await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="${d.slug}"]')`, 15000);
    const text = ['**Integration: where to look**', '**What happened:**', `- The hook is at ${FILE}:3 and the export at ${FILE}:2-4.`, `- See comment:${review.id} and doc:${d.slug}.`, '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: 'coordinator', kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('.doc-tab[data-tab-kind="chat"]')?.click()`);
    await T.until('the file links are looked up', `[...document.querySelectorAll('#chat button.fileref')].filter((e) => e.dataset.path === '${FILE}').length === 2`, 20000);
    await T.until('comment: and doc: are links', `['comment:${review.id}', 'doc:${d.slug}'].every((r) => [...document.querySelectorAll('#chat button.ref')].some((e) => e.dataset.ref === r))`, 10000);
    await T.shot('wi-links');
  });

  step('integration: a note the stand-in adds with add_note shows in the window\'s Notes list', async () => {
    const n = tool('builder', 'add_note', { text: 'Check the export with the user', file: FILE, line: 4 });
    assert.equal(n.error, false, n.text);
    await T.openTab('notes');
    await T.until('the note is listed', `[...document.querySelectorAll('#grp-tasknotes .note-row')].some((r) => r.textContent.includes('Check the export with the user'))`, 10000);
  });

  step('integration: put the shared fixture back', async () => {
    fs.writeFileSync(GROUP, keptGroup);
    for (const f of ['comments.jsonl', 'stage.json']) fs.rmSync(path.join(fx.g, f), { force: true });
    fs.rmSync(path.join(fx.repo, 'review'), { recursive: true, force: true });
  });
};
