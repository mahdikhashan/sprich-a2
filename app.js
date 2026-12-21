import { systemPrompt, SCHEMA, LESSONS, levelOf } from './prompt.js';
import { usage, countRequest, cloudflareLeft } from './usage.js';
import { voicesReady, downloadVoices } from './piper.js';
import { track } from './analytics.js';
import { openingLines, afterOwnLine } from './script.js';
import { castVoices } from './voices.js';
import { startRecording, stopRecording, cancelRecording, isRecording, speak, stopSpeaking, unlockSpeech, releaseSound } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// An icon from icons/icons.svg.
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `icons/icons.svg#${name}`);
  svg.append(use);
  return svg;
}

// Left over from earlier versions.
localStorage.removeItem('wholeDialogue');
localStorage.removeItem('done'); // did not say which role was played

const settings = {
  get rate() { return Number(localStorage.getItem('rate') ?? 0.9); },
  get voice() { return localStorage.getItem('voice') ?? 'piper'; },
  get level() { return localStorage.getItem('level') ?? 'A2'; },
};

let conversations = [];
let currentLesson = null;
let current = null; // the conversation being set up
let session = null; // { conversation, role, history, userTurns, busy }

// ---------- screens ----------
// home (lesson grid) -> lesson (its dialogues) -> setup (pick a role) -> chat.
// Each step is a browser history entry, so the phone's back button works too.

// Where the learner is, as a path for the statistics.
function screenPath(screen) {
  if (screen === 'lesson') return `/${currentLevel().toLowerCase()}/lektion-${currentLesson}`;
  if (screen === 'setup' || screen === 'chat') return `/${levelOf(current).toLowerCase()}/lektion-${current.lesson}/${screen === 'chat' ? 'chat' : 'rolle'}`;
  return screen === 'home' ? '/' : `/${screen}`;
}

function show(screen) {
  track(screenPath(screen));
  for (const id of ['welcome', 'home', 'lesson', 'setup', 'chat']) $(id).hidden = id !== screen;
  $('back').hidden = screen === 'home' || screen === 'welcome';
  $('chat-heart').hidden = screen !== 'chat';
  if (screen === 'chat') $('chat-heart').setAttribute('aria-pressed', favorites().has(favoriteId(current)));
  $('open-settings').hidden = screen !== 'home';
  $('title').textContent = {
    welcome: 'Willkommen',
    home: 'Sprich Deutsch',
    lesson: `Lektion ${currentLesson}`,
    setup: current && `${levelOf(current)} · L${current.lesson} · ${current.title}`,
    chat: current && `${levelOf(current)} · L${current.lesson} · ${current.title}`,
  }[screen];
}

function go(screen) {
  history.pushState(screen, '');
  show(screen);
}

window.onpopstate = (event) => {
  holdCancel();
  hush();
  setBusy(false);
  session = null;
  const screen = event.state ?? 'home';
  // A chat cannot be resumed with "forward", so show its role choice instead.
  show(screen === 'chat' ? 'setup' : screen);
  if (screen === 'lesson') renderLesson();
  if (screen === 'setup' || screen === 'chat') renderRoles();
  renderGrid();
};

$('back').onclick = () => history.back();

const rolesOf = (c) => [...new Set(c.turns.map((t) => t.s))];

// Items appear one after the other.
function stagger(node, i) {
  node.style.setProperty('--i', Math.min(i, 12));
  return node;
}

// Favourites are remembered on this device, by lesson and title.
// Some titles occur twice in a lesson; the later ones get a number.
let ids = new Map();
function nameDialogues() {
  const seen = {};
  ids = new Map(conversations.map((c) => {
    const id = `${levelOf(c) === 'A2' ? '' : `${levelOf(c)}|`}${c.lesson}|${c.title}`;
    seen[id] = (seen[id] ?? 0) + 1;
    return [c, seen[id] > 1 ? `${id}#${seen[id]}` : id];
  }));
}
const favoriteId = (c) => ids.get(c);

// Roles the learner has played to the end of their dialogue, on this device.
const playedRoles = () => new Set(JSON.parse(localStorage.getItem('played') ?? '[]'));
const playedId = (c, role) => `${favoriteId(c)}|${role}`;
function markPlayed(c, role) {
  localStorage.setItem('played', JSON.stringify([...playedRoles().add(playedId(c, role))]));
}
function progressOf(c, played = playedRoles()) {
  const roles = rolesOf(c);
  return { done: roles.filter((role) => played.has(playedId(c, role))).length, total: roles.length };
}

// A ring that fills with every role played; a check mark once all are.
function progressRing(c) {
  const { done, total } = progressOf(c);
  const ring = el('span', { className: 'ring', role: 'img', ariaLabel: `${done} von ${total} Rollen geschafft` },
    done === total ? icon('check') : el('small', { textContent: `${done}/${total}` }));
  ring.style.setProperty('--part', `${(done / total) * 100}%`);
  return ring;
}
const favorites = () => new Set(JSON.parse(localStorage.getItem('favorites') ?? '[]'));

function toggleFavorite(c) {
  const all = favorites();
  const removed = all.delete(favoriteId(c));
  if (!removed) all.add(favoriteId(c));
  track(removed ? '/favorit/entfernt' : '/favorit/neu');
  localStorage.setItem('favorites', JSON.stringify([...all]));
}

// A dialogue with its heart. "prefix" names the lesson where that is not obvious.
function dialogueRow(c, prefix = '') {
  const loved = favorites().has(favoriteId(c));
  const heart = el('button', { className: 'heart', ariaLabel: 'Favorit' }, icon('heart'));
  heart.setAttribute('aria-pressed', loved);
  heart.onclick = () => {
    toggleFavorite(c);
    heart.setAttribute('aria-pressed', favorites().has(favoriteId(c)));
    renderFavorites();
  };
  const { done, total } = progressOf(c);
  return el('div', { className: `row${done === total ? ' done' : done ? ' started' : ''}` },
    progressRing(c),
    el('button', { className: 'item', onclick: () => openSetup(c) },
      `${prefix}${c.title} · ${rolesOf(c).join(', ')}`,
      el('small', { textContent: c.turns[0].t })),
    heart);
}

// The heart at the top of the chat belongs to the dialogue being played.
$('chat-heart').onclick = () => {
  toggleFavorite(current);
  $('chat-heart').setAttribute('aria-pressed', favorites().has(favoriteId(current)));
};

function renderFavorites() {
  const all = favorites();
  const loved = conversations.filter((c) => levelOf(c) === currentLevel() && all.has(favoriteId(c)));
  $('favorites').hidden = !loved.length;
  $('favorite-list').replaceChildren(...loved.map((c) => dialogueRow(c, `L${c.lesson} · `)));
}

// The level whose tab is selected (or the only one there is).
function currentLevel() {
  const levels = [...new Set(conversations.map(levelOf))].sort();
  return levels.includes(settings.level) ? settings.level : levels[0];
}

function renderLevels() {
  const levels = [...new Set(conversations.map(levelOf))].sort();
  // With only one level there is nothing to choose.
  const level = currentLevel();
  $('levels').hidden = levels.length < 2;
  $('levels').replaceChildren(...levels.map((name) => {
    const button = el('button', { textContent: name, onclick: () => { localStorage.setItem('level', name); renderGrid(); } });
    button.setAttribute('aria-pressed', name === level);
    return button;
  }));
  return level;
}

function renderGrid() {
  renderUsage();
  renderFavorites();
  const level = renderLevels();
  const ofLevel = conversations.filter((c) => levelOf(c) === level);
  const lessons = [...new Set(ofLevel.map((c) => c.lesson))].sort((a, b) => a - b);
  $('grid').replaceChildren(...lessons.map((lesson, i) => {
    const inLesson = ofLevel.filter((c) => c.lesson === lesson);
    const count = inLesson.length;
    const about = LESSONS[level]?.[lesson];
    const played = playedRoles();
    const roles = inLesson.map((c) => progressOf(c, played));
    const done = roles.reduce((sum, p) => sum + p.done, 0);
    const total = roles.reduce((sum, p) => sum + p.total, 0);
    const progress = done === total ? ' done' : done ? ' started' : '';
    return stagger(el('button', { className: `tile${progress}`, onclick: () => openLesson(level, lesson) },
      el('span', { className: 'badge' }, icon(about?.icon ?? 'message-circle')),
      el('strong', { textContent: lesson }),
      el('span', { textContent: about?.title ?? 'Lektion' }),
      el('small', { textContent: done ? `${done} von ${total} Rollen geschafft` : count === 1 ? '1 Dialog' : `${count} Dialoge` })), i);
  }));
}

let openLevel = null;

function renderLesson() {
  $('list').replaceChildren(...conversations
    .filter((c) => levelOf(c) === openLevel && c.lesson === currentLesson)
    .map((c, i) => stagger(dialogueRow(c), i)));
}

function openLesson(level, lesson) {
  openLevel = level;
  currentLesson = lesson;
  const about = LESSONS[level]?.[lesson];
  $('theme').replaceChildren(...(about ? [icon(about.icon), ` ${level} · ${about.title}`] : []));
  renderLesson();
  $('lesson').scrollTop = 0;
  go('lesson');
}

// The role buttons, with a check mark on those already played.
function renderRoles() {
  const played = playedRoles();
  $('roles').replaceChildren(...rolesOf(current).map((role) => {
    const done = played.has(playedId(current, role));
    const button = el('button', { className: done ? 'done' : '', onclick: () => { go('chat'); startChat(current, role); } }, role);
    if (done) button.prepend(icon('check'), ' ');
    return button;
  }));
}

function openSetup(conversation) {
  current = conversation;
  renderRoles();
  $('preview').replaceChildren(...conversation.turns.map((turn) =>
    el('p', {}, el('b', { textContent: `${turn.s}: ` }), turn.t)));
  $('setup').scrollTop = 0;
  go('setup');
}

// ---------- chat ----------
const FINISHED = 'Der Dialog ist zu Ende. Gut gemacht!';

function startChat(conversation, role) {
  unlockSpeech();
  session = { conversation, role, history: [], userTurns: 0, busy: false, ended: false, pending: [] };
  setBusy(false);
  $('messages').replaceChildren();

  // If others speak first in the original, open with those lines (no API call needed).
  const opening = openingLines(conversation.turns, role);
  renderUpcoming();
  // A role whose lines are all spoken has nothing left to do.
  if (!opening.length) return setStatus('Du fängst an. Halte das Mikrofon gedrückt und sprich. Hilfe bekommst du mit „Tipp“.');
  setStatus('Jetzt bist du dran. Halte das Mikrofon gedrückt und sprich.');
  perform(opening);
  session.history.push(
    { role: 'user', content: '(Start)' },
    { role: 'assistant', content: JSON.stringify({ heard: '', speaker: opening.at(-1).s, reply: opening.map((t) => t.t).join(' '), correction: '' }) },
  );
}

// Below the chat, in gray: what comes next in the book's dialogue.
function renderUpcoming() {
  const { turns } = session.conversation;
  // Everything before the learner's next line has been spoken already.
  let seen = 0;
  let from = turns.findIndex((t) => t.s === session.role && seen++ === session.userTurns);
  if (from === -1) from = turns.length;

  const rest = [...session.pending, ...turns.slice(from)];
  const ghosts = rest.map((turn, i) => {
    const mine = turn.s === session.role;
    const words = el('span', { textContent: turn.t });
    return el('div', { className: `msg ghost${mine ? ' me' : ''}${i === 0 ? ' next' : ''}` },
      el('b', { textContent: i === 0 ? `${turn.s} · als Nächstes` : turn.s }), words);
  });
  if (!ghosts.length) {
    ghosts.push(el('p', { className: 'muted end', textContent: FINISHED }));
  }
  $('upcoming').replaceChildren(...ghosts);
  ghosts[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// While another character talks, the mic shows a sound wave and cannot record.
let speech = 0; // counts what has been said, so that only the newest one unlocks the mic

function setSpeaking(on) {
  $('mic').classList.toggle('speaking', on);
  $('mic').disabled = on || Boolean(session?.busy) || Boolean(session?.ended);
}

function hush() {
  speech++;
  stopSpeaking();
  setSpeaking(false);
}

function say(turns, onLine = () => {}) {
  const cast = castVoices(rolesOf(session.conversation));
  const fallback = cast.get(rolesOf(session.conversation).find((r) => r !== session.role));
  const waitingFor = (turn) => `${turn.s} spricht. Bitte warte kurz.`;
  let waiting = waitingFor(turns[0]);
  const current = $('status').textContent;
  const before = current.endsWith('Bitte warte kurz.') ? '' : current;
  const mine = ++speech;
  let line = 0;
  holdCancel();
  setSpeaking(true);
  setStatus(waiting);
  return speak(turns.map((t) => ({ text: t.t, voice: cast.get(t.s) ?? fallback })), {
    rate: settings.rate,
    onSound: () => {
      waiting = waitingFor(turns[line++]);
      setStatus(waiting);
      onLine();
    },
  }).finally(() => {
    if (mine !== speech) return;
    setSpeaking(false);
    if ($('status').textContent === waiting) setStatus(before);
  });
}

// Lines of the others appear one by one, each when its voice starts. Until then
// they stay among the gray lines.
function reveal(owner) {
  if (session !== owner || !owner.pending.length) return;
  const turn = owner.pending.shift();
  addMessage(turn.s, turn.t);
  renderUpcoming();
}

// Whatever was not heard (sound interrupted or blocked) must still be shown.
function revealAll(owner) {
  while (session === owner && owner.pending.length) reveal(owner);
}

function perform(turns) {
  const owner = session;
  revealAll(owner);
  owner.pending = [...turns];
  renderUpcoming();
  const mine = speech + 1;
  say(turns, () => reveal(owner)).finally(() => {
    if (mine === speech) revealAll(owner);
  });
}

function addMessage(speaker, text, { mine = false } = {}) {
  const words = el('span', { textContent: text });
  const name = el('b', { textContent: speaker });
  if (!mine) name.append(el('button', { ariaLabel: 'Nochmal hören', onclick: () => { revealAll(session); say([{ s: speaker, t: text }]); } }, icon('volume-2')));
  const bubble = el('div', { className: mine ? 'msg me' : 'msg' }, name, words);
  $('messages').append(bubble);
  bubble.scrollIntoView({ block: 'nearest' });
  return bubble;
}

const setStatus = (text) => ($('status').textContent = text);

function setBusy(busy) {
  if (session) session.busy = busy;
  $('mic').disabled = busy || Boolean(session?.ended) || $('mic').classList.contains('speaking');
}

// Nothing is added to the chat while waiting; the bubbles appear once the answer is there.
async function send(audio) {
  const current = session;
  setBusy(true);
  setStatus('Bitte warte kurz …');
  try {
    const fallbackSpeaker = rolesOf(current.conversation).find((r) => r !== current.role);
    const answer = await ask(audio, current.history, systemPrompt(current.conversation, current.role), fallbackSpeaker);
    if (session !== current) return; // user left the chat meanwhile
    const { heard, correction } = answer;
    let next = [{ s: answer.speaker, t: answer.reply }];
    let free = true;
    if (heard) {
      const mine = addMessage(current.role, heard, { mine: true });
      if (correction) mine.append(el('span', { className: 'tip' }, icon('pencil'), ` ${correction}`));
      // While the book goes on, its own lines are played, not the AI's reply.
      const book = afterOwnLine(current.conversation.turns, current.role, current.userTurns);
      free = book.free;
      if (!free) next = book.lines;
      current.userTurns++;
    }
    track(`${screenPath('chat')}/${heard ? 'antwort' : 'nicht-verstanden'}`);
    if (heard) renderUpcoming();
    // The dialogue ends with the learner's last line and whatever answers it.
    const { turns } = current.conversation;
    current.ended = current.userTurns >= turns.filter((t) => t.s === current.role).length;
    if (current.ended) markPlayed(current.conversation, current.role);
    // Two lines of the learner in a row: nothing to play in between.
    setStatus(current.ended ? FINISHED : next.length ? '' : 'Jetzt bist du noch einmal dran.');
    if (next.length) perform(next);
    // Keep the transcript in the history, not the audio, to stay small.
    const said = next.map((t) => t.t).join(' ');
    current.history.push(
      { role: 'user', content: heard || '(unverständlich)' },
      { role: 'assistant', content: JSON.stringify({ heard, speaker: next.at(-1)?.s ?? '', reply: said, correction }) },
    );
  } catch (error) {
    track('/fehler/ki');
    if (session === current) setStatus(error.message);
  } finally {
    renderUsage();
    if (session === current) setBusy(false);
  }
}

// Cloudflare runs behind the app's own function (api/chat.js).
async function ask(audio, history, instruction, speaker) {
  const response = await fetch('api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-app-password': encodeURIComponent(localStorage.getItem('password') ?? '') },
    body: JSON.stringify({ system: instruction, messages: history, audio, speaker, schema: SCHEMA }),
  });
  if (response.status === 429) {
    countRequest({ limited: true });
    throw new Error('Für heute ist nichts mehr frei. Bitte versuch es morgen wieder.');
  }
  if (!response.ok) throw new Error('Die KI funktioniert gerade nicht. Bitte versuch es gleich noch einmal.');
  const { neurons, ...answer } = await response.json();
  countRequest({ neurons });
  return answer;
}

// Push to talk: hold the microphone while speaking, let go to send.
let press = null; // { since } while the button is held down
let starting = false; // the browser is still opening the microphone

async function holdStart() {
  if (press || starting || session.busy || $('mic').disabled) return;
  const mine = (press = { since: Date.now() });
  unlockSpeech();
  stopSpeaking();
  $('mic').classList.add('recording');
  setStatus('Ich höre dir zu. Lass los, wenn du fertig bist.');
  starting = true;
  try {
    await startRecording();
    if (press !== mine) cancelRecording(); // let go before the microphone was ready
  } catch {
    holdCancel();
    setStatus('Die App darf das Mikrofon nicht benutzen. Bitte erlaube es im Browser.');
  } finally {
    starting = false;
  }
}

function holdCancel() {
  press = null;
  cancelRecording();
  $('mic').classList.remove('recording');
}

async function holdEnd() {
  if (!press) return;
  const tooShort = Date.now() - press.since < 400 || !isRecording();
  if (tooShort) {
    holdCancel();
    return setStatus('Halte das Mikrofon gedrückt, während du sprichst.');
  }
  press = null;
  $('mic').classList.remove('recording');
  unlockSpeech(); // iOS counts the release, not the press, as the tap
  releaseSound();
  $('mic').classList.remove('sent');
  void $('mic').offsetWidth; // restart the animation
  $('mic').classList.add('sent');
  try {
    const data = await stopRecording();
    await send(data);
  } catch {
    setStatus('Die Aufnahme hat nicht funktioniert. Bitte versuch es noch einmal.');
  }
}

const mic = $('mic');
mic.onpointerdown = (event) => {
  if (event.button !== 0) return;
  mic.setPointerCapture(event.pointerId); // a sliding finger must not end the recording
  holdStart();
};
mic.onpointerup = holdEnd;
mic.onpointercancel = holdCancel;
mic.oncontextmenu = (event) => event.preventDefault(); // long press must not open a menu
mic.onkeydown = (event) => {
  if (![' ', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (!event.repeat) holdStart();
};
mic.onkeyup = (event) => {
  if ([' ', 'Enter'].includes(event.key)) holdEnd();
};
// Switching apps or a phone call must not leave the microphone open.
window.addEventListener('blur', () => { if (press) holdCancel(); });

$('hint').onclick = () => {
  const lines = session.conversation.turns.filter((t) => t.s === session.role);
  const line = lines[session.userTurns];
  setStatus(line ? `Im Buch heißt es: „${line.t}“` : FINISHED);
};

$('restart').onclick = () => {
  holdCancel();
  hush();
  setBusy(false);
  startChat(session.conversation, session.role);
};

// ---------- usage ----------

function renderUsage() {
  const today = usage();
  const left = cloudflareLeft();
  $('cf-bar').value = left;
  $('cf-usage').textContent = today.limited
    ? 'Für heute ist nichts mehr frei. Um 00:00 Uhr (UTC) geht es wieder.'
    : `Noch etwa ${left} % frei. Antworten heute: ${today.requests}. Um 00:00 Uhr (UTC) beginnt alles neu.`;
}

// ---------- voices ----------

async function offerVoices() {
  $('voices').hidden = settings.voice === 'device' || (await voicesReady().catch(() => true));
}

// One download, whoever asked for it; both places show the progress.
let download = null;
function loadVoices() {
  const say = (text) => {
    $('voices').textContent = text;
    $('welcome-status').textContent = text;
  };
  $('voices').disabled = true;
  download ??= downloadVoices((percent) => say(`Die Stimmen werden geladen: ${percent} %`))
    .then(() => {
      $('voices').hidden = true;
      say('Die neuen Stimmen sind jetzt da.');
      track('/stimmen/geladen');
      return true;
    })
    .catch(() => {
      say('Das Laden hat nicht geklappt. Tippe noch einmal.');
      return false;
    })
    .finally(() => {
      download = null;
      $('voices').disabled = false;
    });
  return download;
}

$('voices').onclick = loadVoices;

// ---------- first visit ----------
// Only one thing to choose: the voice.

function welcome() {
  show('welcome');
}

function finishWelcome() {
  localStorage.setItem('onboarded', 'yes');
  track(`/start/stimme-${settings.voice}`);
  show('home');
  offerVoices();
}

let downloading = false;
$('welcome-form').onsubmit = async (event) => {
  event.preventDefault();
  if (downloading) return finishWelcome(); // the download goes on in the background

  const voice = new FormData($('welcome-form')).get('voice');
  localStorage.setItem('voice', voice);
  if (voice === 'device' || (await voicesReady())) return finishWelcome();

  downloading = true;
  $('welcome-next').textContent = 'Schon anfangen';
  const done = await loadVoices();
  downloading = false;
  if (localStorage.getItem('onboarded')) return;
  if (done) return finishWelcome();
  $('welcome-next').textContent = 'Noch einmal';
};

// ---------- settings ----------

function openSettings() {
  $('voice').value = settings.voice;
  $('rate').value = settings.rate;
  renderUsage();
  $('settings').showModal();
}
$('open-settings').onclick = openSettings;
$('settings').addEventListener('close', () => {
  localStorage.setItem('voice', $('voice').value);
  localStorage.setItem('rate', $('rate').value);
  offerVoices();
});

// ---------- data ----------
// The course dialogues are served only with the right password (see middleware.js).

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

async function load() {
  const password = localStorage.getItem('password') ?? '';
  let response;
  try {
    response = await fetch('data/conversations.json', { headers: { 'x-app-password': encodeURIComponent(password) } });
  } catch {
    return notice('Du hast keine Internetverbindung. Bitte lade die Seite noch einmal.');
  }
  if (response.status === 401) {
    $('unlock').hidden = false;
    return notice(password ? 'Das Passwort ist leider falsch.' : 'Bitte gib das Passwort ein.');
  }
  // A clone of the public repo has no course data, only the examples.
  const usesSamples = response.status === 404;
  if (usesSamples) response = await fetch('samples.json');
  if (!response.ok) return notice(`Die Dialoge konnten nicht geladen werden (${response.status}).`);
  conversations = await response.json();
  nameDialogues();
  $('unlock').hidden = true;
  notice(usesSamples ? 'Das sind nur Beispiele, nicht die Dialoge aus dem Buch.' : '');
  renderGrid();
  if (!localStorage.getItem('onboarded')) welcome();
}

$('unlock').onsubmit = (event) => {
  event.preventDefault();
  localStorage.setItem('password', $('password').value);
  load();
};

// Left over from earlier versions that could also use Gemini.
for (const name of ['key', 'provider', 'model', 'usage-gemini']) localStorage.removeItem(name);
offerVoices();
history.replaceState('home', '');
track('/'); // the visit itself; later screens are recorded in show()
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
