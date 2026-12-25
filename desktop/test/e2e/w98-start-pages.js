module.exports = (step, T) => {
  const { assert } = T;
  const PAGES = [
    { kind: 'skill', key: 'skill:pstack:how', full: 'pstack:how' }, { kind: 'rules', key: 'rules' }, { kind: 'dictionary', key: 'dictionary' }, { kind: 'comments', key: 'comments' },
    { kind: 'sessions', key: 'sessions' }, { kind: 'board', key: 'board' }, { kind: 'issues', key: 'issues' }, { kind: 'newtask', key: 'newtask' }, { kind: 'results', key: 'results' },
    { kind: 'note-new', key: 'note-new' }, { kind: 'note', key: 'note:gone', id: 'gone' }, { kind: 'taskdoc', key: 'taskdoc:gone', slug: 'gone' }, { kind: 'issue', key: 'issue:gone', issue: 'gone' },
    { kind: 'file', key: 'file:gone.js', path: 'gone.js' },
  ];

  step('W98 A window starts whole whichever page was open last: the task is read, one side bar part shows and nothing fails', async () => {
    const said = [], hear = (e) => { if (/Uncaught/.test(e.message)) said.push(e.message); };
    T.wc.on('console-message', hear);
    try {
      for (const page of PAGES) {
        said.length = 0;
        await T.js(`window.__before = true; Tabs.open(${JSON.stringify(page)}); setLayout({ ...S.layout, activity: 'skills', sideOpen: true }); return 1`);
        await T.sleep(300);
        T.wc.reload();
        await T.until(`${page.kind}: the page is loaded again`, `!window.__before && document.readyState === 'complete' && typeof S !== 'undefined'`, 20000);
        await T.until(`${page.kind}: the task is read; it said: ${said.join(' ')}`, `!!S.st && !!S.router`, 6000);
        assert.deepEqual([said, await T.js(`return document.querySelector('#side').dataset.tab`)], [[], 'skills'], page.kind);
        await T.js(`Tabs.close(${JSON.stringify(page.key)}); return 1`);
      }
    } finally {
      T.wc.off('console-message', hear);
      await T.js(`setLayout({ ...S.layout, activity: 'chat' }); return 1`);
    }
  });
};
