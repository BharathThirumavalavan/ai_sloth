'use strict';

const FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'];
const MODELS = { list: FAMILIES.map((id) => ({ id, name: capital(id), older: false })) };
const familyOf = (m) => FAMILIES.find((f) => String(m || '').includes(f)) || null;
const modelPick = (m) => (MODELS.list.some((x) => x.id === m) ? m : familyOf(m));
const modelName = (m) => (m ? MODELS.list.find((x) => x.id === modelPick(m))?.name || capital(String(m)) : '');
const modelOptions = () => [...MODELS.list].sort((a, b) => a.older - b.older).map((x) => [x.id, x.name]);
function sessionModel(words) {
  const [model, ...rest] = String(words || '').split(' · ');
  return [modelName(model), ...rest].filter(Boolean).join(' · ');
}

function takeModels(r) {
  if (!r?.models?.length) return;
  MODELS.list = r.models;
  repaintSessions();
  paintModel();
}

async function readModels() {
  const r = await api.call('models', {});
  takeModels(r);
  if (r && !r.error && !r.fresh) takeModels(await api.call('models', { refresh: true }));
}
