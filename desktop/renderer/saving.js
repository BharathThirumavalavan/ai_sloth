'use strict';
const tabOf = (key) => Layout.groupOf(S.layout, key)?.tabs.find((t) => t.key === key);
const savesItself = (tab) => prefs.autoSave !== false && tab?.kind === 'file';
const closeWords = (tab, name, dirty) => (dirty ? `Close ${name}: not saved, ${savesItself(tab) ? 'saves it' : 'asks'} first` : Shortcuts.say(`Close ${name}`, 'closeTab'));

function saveTab(tab, rt, force = false) {
  rt.saving = Promise.resolve(rt.saving).catch(() => {}).then(() => writeTab(tab, rt, force));
  return rt.saving;
}
async function saveByItself(key) {
  const tab = tabOf(key), rt = D.open.get(key);
  await rt?.saving;
  if (!savesItself(tab) || !isDirty(key) || !rt.editable || rt.refused === rt.model.getAlternativeVersionId()) return;
  const version = rt.model.getAlternativeVersionId();
  if (await saveTab(tab, rt)) return;
  rt.refused = version;
  status(`${base(tab.path)} is not saved: open it to choose which version to keep.`, 'bad');
}
function saveLeftFiles() {
  const typingIn = [...G.values()].find((g) => g.code?.hasWidgetFocus())?.codeKey;
  for (const key of [...D.open.keys()].filter((k) => k !== typingIn && isDirty(k))) saveByItself(key);
}

async function askUnsaved(asked) {
  for (const key of asked) await saveByItself(key);
  const keys = asked.filter(isDirty);
  if (!keys.length) return true;
  const answer = await M3.choose({ icon: 'warning', headline: keys.length === 1 ? `Save changes to ${tabKind(tabOf(keys[0])).name(tabOf(keys[0]))}?` : `${keys.length} files have changes that are not saved`,
    body: "Your edits are lost if you don't save them.",
    choices: [{ label: 'Cancel', variant: 'text', value: null }, { label: "Don't save", variant: 'text', value: 'discard' }, { label: 'Save', value: 'save' }] });
  if (answer !== 'save') return answer === 'discard';
  for (const key of keys) {
    const g = Layout.groupOf(S.layout, key);
    if (g && activeTab(g.id)?.key !== key) showTab(key, g.id);
    await save(false, g?.id);
    if (isDirty(key)) return false;
  }
  return true;
}
const leaveOk = () => askUnsaved([...D.open.keys()].filter((k) => isDirty(k) && tabOf(k)));
