'use strict';

const SESSION_STATES = { working: ['success', 'Working'], waiting: ['warn', 'Waiting for you'], idle: ['neutral', 'Idle'], resuming: ['info', 'Resuming'], stopped: ['neutral', 'Stopped'], ended: ['neutral', 'Ended'],
  unknown: ['neutral', 'Not known'] };
const RESUME = { going: new Set(), failed: new Map() };
const stateOf = (c) => (RESUME.going.has(c?.name) ? 'resuming' : c?.state);
const sessionLook = (c) => SESSION_STATES[stateOf(c)] || SESSION_STATES.unknown;

const taskLook = (t) => (t.waiting > 0 ? 'waiting' : { running: 'working', asks: 'waiting' }[t.state] || t.state);

function awaitsStart(c) {
  if (S.sendingTo === c.name) return true;
  const last = S.st?.items.findLast((it) => it.type === 'you' && chatOf(it) === c.name);
  return !!last?.unanswered && Date.now() < Date.parse(last.late_at);
}

function sessionLine(c) {
  const state = S.team?.ok ? stateOf(c) : null;
  if (state === 'resuming') return { moving: true, text: `Bringing ${c.label} back…` };
  if (state === 'stopped') return RESUME.failed.has(c.name) ? { text: `${c.label} did not start. ${RESUME.failed.get(c.name)}`, action: 'Try again' } : { text: `${c.label} is stopped`, action: 'Resume' };
  if (state === 'working') return { moving: true, text: `${c.label} is working` };
  if (state === 'idle' && awaitsStart(c)) return { moving: true, text: `Waiting for ${c.label} to start…` };
  return { text: '' };
}

function paintNow() {
  const c = openChat(), { text, moving = false, action = null } = sessionLine(c), words = $('#working-text');
  if (words.textContent !== text) words.textContent = text;
  $('#working-wave').hidden = !moving && !!text;
  keyed($('#working-action'), [c?.name, action], () => action && M3.button({ label: action, icon: 'play_arrow', variant: 'tonal', onClick: () => resumeSession(c.name) }));
}

function paintSessionState() {
  if (!S.team) return;
  paintTeam();
  paintChats();
  repaintSessions();
}

async function resumeSession(role, model = null, effort = null) {
  RESUME.failed.delete(role);
  RESUME.going.add(role);
  paintSessionState();
  const r = await api.restartSession(role, model, effort).catch((e) => ({ ok: false, status: e.message }));
  if (!r.ok) RESUME.failed.set(role, String(r.status).replace(/^Not restarted: /, ''));
  await readTeam();
  RESUME.going.delete(role);
  paintSessionState();
  say(r);
  return r;
}

async function bringSessionsBack() {
  const { away } = await api.sessionsAway(), back = [];
  away.forEach((role) => RESUME.going.add(role));
  paintSessionState();
  for (const role of away) {
    // A restart ends the terminal first, so one that came up meanwhile is left alone.
    if (!(await api.sessionsAway()).away.includes(role)) { RESUME.going.delete(role); continue; }
    if ((await resumeSession(role)).ok) back.push(role);
  }
  paintSessionState();
  if (back.length && back.length === away.length) status(`Resumed with their history: ${back.map(roleName).join(', ')}.`);
}
