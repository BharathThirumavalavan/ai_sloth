module.exports = (step, T) => {
  const { assert, fs, path, fx, tool } = T;
  const SKILL = path.join(__dirname, '..', '..', '..', 'skill', 'scripts');
  const env = () => ({ ...process.env, SHARED_SPACE_ROOT: fx.root });
  const FILE = 'review/int.tsx';
  const GROUP = path.join(fx.g, 'group.json');
  let keptGroup = null;
  const json = (r) => JSON.parse(r.text);
  const gs = (...a) => fx.python([path.join(SKILL, 'group.py'), ...a], { env: env() });
  const comment = (id) => JSON.parse(gs('comment', fx.issue, 'list')).concat([]).find((c) => c.id === id)
    ?? fs.readFileSync(path.join(fx.g, 'comments.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => c.id === id).at(-1);
  const { commentCard: CARD, pressOnComment: press } = T;
  const resolveInList = async (id) => {
    await T.js(`openFindings()`);
    const button = (label) => `[...document.querySelectorAll('[data-finding="${id}"] button')].find((b) => b.textContent === '${label}')`;
    await T.until(`finding ${id} in Review comments`, `!!${button('Resolve comment')}`, 15000);
    await T.fromMore(`[data-finding="${id}"]`, 'Resolve with comment');
    await T.until('the box for how to fix it', `!!document.querySelector('[data-finding="${id}"] textarea')`);
    await T.js(`const t = document.querySelector('[data-finding="${id}"] textarea'); t.value = 'Keep it as it is.'; t.dispatchEvent(new Event('input', { bubbles: true })); ${button('Resolve')}.click()`);
  };
  const wait = async (what, f) => { for (let i = 0; i < 100; i++) { if (f()) return; await T.sleep(100); } assert.fail(`timed out: ${what}`); };
  const REVIEW = 'chat2';
  let review, info;

  step('integration: a stand-in reviewer\'s add_comment (review and info) through its own tool server shows on the line in the window', async () => {
    keptGroup = fs.readFileSync(GROUP, 'utf8');
    const kept = JSON.parse(keptGroup);
    fs.writeFileSync(GROUP, JSON.stringify({ ...kept, front: 'ai_sloth', agents: { ...kept.agents, [REVIEW]: { helper: true, label: 'Review', step: 'review', model: 'opus' } } }));
    fs.rmSync(path.join(fx.g, 'comments.jsonl'), { force: true });
    fs.mkdirSync(path.join(fx.repo, 'review'), { recursive: true });
    fs.writeFileSync(path.join(fx.repo, FILE), "import { useEffect } from 'react';\nconst userName = 1;\nuseEffect(() => go());\nexport { userName };\n");
    review = json(tool(REVIEW, 'add_comment', { file: FILE, line: 2, body: 'userName breaks the naming rule', severity: 'major', reviewer: 'thermos' }));
    info = json(tool(REVIEW, 'add_comment', { file: FILE, line: 4, body: 'Exported for the tests only', kind: 'info' }));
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

  step('integration: the user\'s Resolve in the window is the resolved status the engine reads', async () => {
    await resolveInList(review.id);
    await wait('the window wrote the user\'s Resolve', () => comment(review.id)?.status === 'resolved');
  });

  step('integration: an agent\'s resolved_by_ai shows as an AI fix to accept; Accept in the window ends it for the engine', async () => {
    const k = json(tool(REVIEW, 'add_comment', { file: FILE, line: 3, body: 'useEffect has no dependency list', severity: 'major', reviewer: 'thermos' }));
    const marked = json(tool(T.SESSION, 'mark_resolved_by_ai', { id: k.id, body: 'Added [] as its dependencies.' }));
    assert.equal(marked.status, 'resolved_by_ai');
    await T.until('the window shows the comment', `document.querySelector('${CARD(k.id)} [data-role]')?.textContent === 'resolved'`, 15000);
    await resolveInList(k.id);
    await wait('accepted', () => comment(k.id)?.status === 'resolved');
  });

  step('integration: the window\'s Delete on an info comment is a "deleted" line the engine reads', async () => {
    await press(info.id, 'Delete');
    await wait('deleted', () => comment(info.id)?.status === 'deleted');
    assert.equal(JSON.parse(gs('comment', fx.issue, 'list')).some((c) => c.id === info.id), false, 'gone from the list, kept in the store');
  });

  step('integration: a lint rule with a stand-in ESLint becomes a comment the window shows, which never holds the review', async () => {
    const lintFile = JSON.parse(fx.python([path.join(SKILL, 'rules.py'), 'show'], { env: env() })).lint.file;
    fs.mkdirSync(path.dirname(lintFile), { recursive: true });
    fs.writeFileSync(lintFile, JSON.stringify({ version: 1, rules: [{ id: 'L1', words: "Don't use useEffect without dependencies", approved: 'test',
      enforce: { javascript: { linter: 'eslint', plugin: 'eslint-plugin-react-hooks', rule: 'react-hooks/exhaustive-deps' } } }] }));
    for (const p of ['eslint-plugin-react-hooks', '@typescript-eslint/parser']) {
      fs.mkdirSync(path.join(fx.repo, 'node_modules', p), { recursive: true });
      fs.writeFileSync(path.join(fx.repo, 'node_modules', p, 'package.json'), '{}');
    }
    const bin = path.join(fx.repo, 'node_modules', '.bin');
    fs.mkdirSync(bin, { recursive: true });
    fx.standIn(path.join(bin, 'eslint'), `#!/bin/sh\ncat >/dev/null\necho '[{"filePath": "x", "messages": [{"ruleId": "react-hooks/exhaustive-deps", "line": 3, "endLine": 3, "message": "React Hook useEffect has a missing dependency"}]}]'\n`);
    const pack = path.join(bin, '..', 'eslint'), found = [{ filePath: 'x', messages: [{ ruleId: 'react-hooks/exhaustive-deps', line: 3, endLine: 3, message: 'React Hook useEffect has a missing dependency' }] }];
    // Windows starts the package's own script
    fs.mkdirSync(pack);
    fs.writeFileSync(path.join(pack, 'package.json'), '{"bin": "eslint.js"}');
    fs.writeFileSync(path.join(pack, 'eslint.js'), `console.log(${JSON.stringify(JSON.stringify(found))});`);
    const out = JSON.parse(gs('comment', fx.issue, 'lint'));
    const lint = out.comments.find((c) => c.file === FILE);
    assert.ok(lint && lint.kind === 'lint' && !lint.blocking && lint.rule === 'L1', JSON.stringify(out));
    await T.js(`dispatchEvent(new Event('focus'))`);
    await T.until('the lint comment shows on line 3', `!!document.querySelector('${CARD(lint.id)}')`, 15000);
    fs.rmSync(path.join(fx.repo, 'node_modules'), { recursive: true, force: true });
    fs.rmSync(lintFile, { force: true });
  });

  step('integration: a doc the stand-in adds with add_doc appears in the window without a reload, and doc: and file links in chat are links', async () => {
    const d = json(tool(T.SESSION, 'add_doc', { title: 'Integration notes', text: '# Integration notes\n\nThe engine and the window agree.\n', summary: 'What the integration test found' }));
    await T.openTab('notes');
    await T.until('the doc is listed', `!!document.querySelector('#grp-taskdocs [data-id="${d.slug}"]')`, 15000);
    const text = ['**Integration: where to look**', '**What happened:**', `- The hook is at ${FILE}:3 and the export at ${FILE}:2-4.`, `- See comment:${review.id} and doc:${d.slug}.`, '**Nothing needed**'].join('\n');
    fs.appendFileSync(path.join(fx.g, 'inbox.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), from: T.SESSION, kind: 'info', text, report: null, by: 'test' })}\n`);
    await T.js(`document.querySelector('.doc-tab[data-tab-kind="chat"]')?.click()`);
    await T.until('the file links are looked up', `[...document.querySelectorAll('#chat button.fileref')].filter((e) => e.dataset.path === '${FILE}').length === 2`, 20000);
    await T.until('comment: and doc: are links', `['comment:${review.id}', 'doc:${d.slug}'].every((r) => [...document.querySelectorAll('#chat button.ref')].some((e) => e.dataset.ref === r))`, 10000);
    await T.shot('wi-links');
  });


  step('integration: put the shared fixture back', async () => {
    fs.writeFileSync(GROUP, keptGroup);
    fs.rmSync(path.join(fx.g, 'comments.jsonl'), { force: true });
    fs.rmSync(path.join(fx.repo, 'review'), { recursive: true, force: true });
  }, true);
};
