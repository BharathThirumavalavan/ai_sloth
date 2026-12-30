'use strict';

const SESSION_STATES = { working: ['success', 'Working'], waiting: ['warn', 'Waiting for you'], idle: ['neutral', 'Idle'], resuming: ['info', 'Resuming'], stopped: ['neutral', 'Stopped'], ended: ['neutral', 'Ended'],
  unknown: ['neutral', 'Not known'] };
const RESUME = { going: new Set(), failed: new Map() };
const stateOf = (c) => (RESUME.going.has(c?.name) ? 'resuming' : c?.state);
const sessionLook = (c) => SESSION_STATES[stateOf(c)] || SESSION_STATES.unknown;

const STOP_SETTLES_MS = 1500;
const SHORT_STOPS = { since: new Map(), timer: null };
const forgetStop = (name) => SHORT_STOPS.since.delete(name);
const liveList = (name) => S.st?.items.findLast((it) => it.type === 'steps' && it.live && it.from === name);
const liveSteps = (name) => liveList(name)?.steps;

function mayBeShort({ name, state }) {
  const shown = sessionRow(name)?.state;
  return state === 'waiting' ? !!shown && shown !== 'waiting' : state === 'idle' && shown === 'working' && !!liveSteps(name);
}

// A call that is already allowed shows the terminal's question for a moment, and several in a row look like one long wait: each new step starts the wait again.
function holdShortStops(chats) {
  const now = Date.now(), { since } = SHORT_STOPS;
  const held = chats.filter((c) => {
    if (!mayBeShort(c)) { forgetStop(c.name); return false; }
    const steps = JSON.stringify(liveSteps(c.name));
    if (since.get(c.name)?.steps !== steps || !since.has(c.name)) since.set(c.name, { at: now, steps });
    return now - since.get(c.name).at < STOP_SETTLES_MS;
  });
  clearTimeout(SHORT_STOPS.timer);
  if (held.length) SHORT_STOPS.timer = setTimeout(() => refreshTeam(true), Math.min(...held.map(({ name }) => since.get(name).at + STOP_SETTLES_MS - now)));
  return chats.map((c) => (held.includes(c) ? { ...c, state: 'working', group: 'working' } : c));
}

const asksHere = (t) => t.state === 'asks' && !(t.current && S.team && !rolesAtPrompt().length);
const taskLook = (t) => (t.waiting > 0 || asksHere(t) ? 'waiting' : { running: 'working', asks: 'working' }[t.state] || t.state);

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
  sendReady();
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
