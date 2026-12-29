'use strict';

const linesOf = (el) => {
  const skip = new Set(M3.actionsOf(el).map((it) => it.label));
  return el.innerText.split('\n').map((l) => l.trim()).filter((l) => l && !skip.has(l)).join('\n');
};
const copyItem = (text, label = 'Copy') => text && { label, icon: 'content_copy', onClick: () => api.copy(text) };
const pressItem = (b, label, glyph) => b && !b.disabled && { label, icon: glyph, onClick: () => b.click() };

M3.contextMenu(document, 'button[data-link], #items [data-activity]', (el) => [
  el.tagName === 'BUTTON' && el.dataset.kind !== 'secret' && { label: 'Open', icon: 'open_in_new', onClick: () => el.click() },
  el.dataset.link ? { label: 'Copy link', icon: 'link', shortcut: 'Ctrl+C', onClick: () => api.copy(el.dataset.link) } : copyItem(el.innerText.trim()),
]);
addEventListener('keydown', (e) => {
  const el = document.activeElement;
  if ((e.ctrlKey || e.metaKey) && e.key === 'c' && el?.matches('button[data-link]') && !String(getSelection()).trim()) api.copy(el.dataset.link);
});

const openItems = (name) => [
  { label: 'Progress', icon: 'timeline', disabled: !name, onClick: () => openProgress(name) },
  { label: 'Terminal', icon: 'terminal', disabled: !name, onClick: () => openSession(name) },
];
const sessionItems = (el) => [
  ...openItems(el.dataset.chat),
  'divider',
  sessionRow(el.dataset.chat)?.state === 'stopped' && { label: 'Resume', icon: 'play_arrow', onClick: () => resumeSession(el.dataset.chat) },
  ...rowItems(el),
  { label: 'Rename', icon: 'edit', shortcut: 'F2', onClick: () => renameChat(el.dataset.chat) },
  { label: 'Hand off', icon: 'move_up', onClick: async () => { status(`Asking ${roleName(el.dataset.chat)} for its handoff…`); say(await api.call('helper_handoff', { name: el.dataset.chat })); } },
  'divider',
  { label: 'End session', icon: 'close', onClick: () => endChat(el.dataset.chat) },
];
M3.contextMenu(document, '#grp-chats [data-chat]', sessionItems);

M3.contextMenu(document, '#chat .item.note, #chat .item.you', (el) => {
  const text = (el.querySelector('.note-body, .bubble') || el).innerText.trim();
  return [
    copyItem(text),
    text && { label: 'Ask in chat', icon: 'reply', onClick: () => REPLY.ask(text, el.dataset.at || null) },
    el.dataset.msg && { label: 'Copy link', icon: 'link', onClick: () => api.copy(`msg:${el.dataset.msg}`) },
    'divider',
    ...M3.actionsOf(el.querySelector(':scope > .head')),
  ];
});

M3.contextMenu(document, '[data-finding]', (el) => (el.querySelector('textarea') ? [] : [
  ...M3.actionsOf(el.lastElementChild),
  'divider',
  copyItem(el.children[1]?.innerText.trim()),
]));

M3.contextMenu(document, '.cm-chat[data-comment]', (el) => [
  pressItem([...el.querySelectorAll('button')].find((b) => b.textContent.endsWith('Open the finding')), 'Open the finding', 'comment'),
  pressItem(el.querySelector('button[data-kind="path"]'), 'Open the file', 'description'),
  'divider',
  copyItem(el.children[1]?.innerText.trim()),
]);

M3.contextMenu(document, '.cm-card[data-comment], .rv-held', (el) => {
  const words = el.querySelector('.cursor-text');
  return el.querySelector('textarea') ? [] : [
    words && { label: 'Edit comment', icon: 'edit', onClick: () => words.click() },
    ...M3.actionsOf(el),
    'divider',
    copyItem((words || el.querySelector('.md, p'))?.innerText.trim()),
  ];
});

M3.contextMenu(document, '[data-dock-card]', (el) => [
  ...M3.actionsOf(el.children[2]),
  'divider',
  ...M3.actionsOf(el.firstElementChild),
]);

M3.contextMenu(document, '.view-notes [class~="group/row"]', (el) => (el.querySelector('textarea, input') ? [] : [
  ...M3.actionsOf(el),
  'divider',
  copyItem(linesOf(el)),
]));

M3.contextMenu(document, '#grp-tasks [data-task]', (el) => [
  !el.classList.contains('current') && { label: 'Open this task', icon: 'open_in_new', onClick: () => el.click() },
  inNewWindow(el.dataset.task),
  typeof openIssue === 'function' && { label: 'Open its progress', icon: 'timeline', onClick: () => openIssue(el.dataset.task) },
  'divider',
  copyItem(el.dataset.task, 'Copy task key'),
]);

M3.contextMenu(document, '[data-board-task]', (el) => [
  el.dataset.boardTask === S.info.issue ? { label: 'Open its progress', icon: 'timeline', onClick: () => Board.progressOf(el.dataset.boardTask) }
    : { label: 'Open this task', icon: 'open_in_new', onClick: () => Board.follow(el.dataset.boardTask) },
  inNewWindow(el.dataset.boardTask),
  'divider',
  ...(taskOf(el.dataset.boardTask) ? taskMenu(taskOf(el.dataset.boardTask)) : []),
  'divider',
  copyItem(el.dataset.boardTask, 'Copy task key'),
]);

M3.contextMenu(document, '[data-issue]', (el) => [
  { label: 'Open its progress', icon: 'timeline', onClick: () => el.click() },
  !taskOf(el.dataset.issue)?.current && { label: 'Open this task', icon: 'open_in_new', onClick: () => switchTask(el.dataset.issue) },
  inNewWindow(el.dataset.issue),
  'divider',
  copyItem(el.dataset.issue, 'Copy task key'),
]);

M3.contextMenu(document, '#grp-secrets .row.secret', (el) => [copyItem(el.querySelector('button.grow')?.textContent, 'Copy name')]);
