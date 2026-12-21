import { systemPrompt, SCHEMA, THEMES } from './prompt.js';
import { castVoices } from './voices.js';
import { startRecording, stopRecording, cancelRecording, isRecording, speak, stopSpeaking, unlockSpeech, releaseSound } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const settings = {
  get key() { return localStorage.getItem('key') ?? ''; },
  get model() { return localStorage.getItem('model') ?? 'gemini-3.5-flash-lite'; },
  get rate() { return Number(localStorage.getItem('rate') ?? 0.9); },
  get showText() { return localStorage.getItem('showText') !== 'no'; },
};

let conversations = [];
let currentLesson = null;
let current = null; // the conversation being set up
let session = null; // { conversation, role, history, userTurns, busy }

// ---------- screens ----------
// home (lesson grid) -> lesson (its dialogues) -> setup (pick a role) -> chat.
// Each step is a browser history entry, so the phone's back button works too.

function show(screen) {
  for (const id of ['home', 'lesson', 'setup', 'chat']) $(id).hidden = id !== screen;
  $('back').hidden = screen === 'home';
  $('toggle-text').hidden = screen !== 'chat';
  $('title').textContent = {
    home: 'Sprich A2',
    lesson: `Lektion ${currentLesson}`,
    setup: `L${current?.lesson} · ${current?.title}`,
    chat: `L${current?.lesson} · ${current?.title}`,
  }[screen];
}

function go(screen) {
  history.pushState(screen, '');
  show(screen);
}

window.onpopstate = (event) => {
  holdCancel();
  stopSpeaking();
  setBusy(false);
  session = null;
  const screen = event.state ?? 'home';
  // A chat cannot be resumed with "forward", so show its role choice instead.
  show(screen === 'chat' ? 'setup' : screen);
};

$('back').onclick = () => history.back();

const rolesOf = (c) => [...new Set(c.turns.map((t) => t.s))];

function dialogueButton(c, prefix = '') {
  return el('button', { className: 'item', onclick: () => openSetup(c) },
    `${prefix}${c.title} · ${rolesOf(c).join(', ')}`,
    el('small', { textContent: c.turns[0].t }));
}

function renderGrid() {
  const lessons = [...new Set(conversations.map((c) => c.lesson))].sort((a, b) => a - b);
  $('grid').replaceChildren(...lessons.map((lesson) => {
    const count = conversations.filter((c) => c.lesson === lesson).length;
    return el('button', { className: 'tile', onclick: () => openLesson(lesson) },
      el('strong', { textContent: lesson }),
      el('span', { textContent: THEMES[lesson] ?? 'Lektion' }),
      el('small', { textContent: count === 1 ? '1 Dialog' : `${count} Dialoge` }));
  }));
}

function openLesson(lesson) {
  currentLesson = lesson;
  $('theme').textContent = THEMES[lesson] ?? '';
  $('list').replaceChildren(...conversations.filter((c) => c.lesson === lesson).map((c) => dialogueButton(c)));
  $('lesson').scrollTop = 0;
  go('lesson');
}

// Searching on the home page looks through all lessons.
function search() {
  const query = $('search').value.trim().toLowerCase();
  $('grid').hidden = Boolean(query);
  const matches = query ? conversations.filter((c) =>
    `${c.title} ${rolesOf(c).join(' ')} ${c.turns.map((t) => t.t).join(' ')}`.toLowerCase().includes(query)) : [];
  $('results').replaceChildren(...matches.map((c) => dialogueButton(c, `L${c.lesson} · `)));
  if (query && !matches.length) $('results').append(el('p', { className: 'muted', textContent: 'Nichts gefunden.' }));
}

function openSetup(conversation) {
  current = conversation;
  $('roles').replaceChildren(...rolesOf(conversation).map((role) =>
    el('button', { textContent: role, onclick: () => { go('chat'); startChat(conversation, role); } })));
  $('preview').replaceChildren(el('p', { textContent: `${conversation.turns[0].s}: „${conversation.turns[0].t}“ …` }));
  go('setup');
}

// ---------- chat ----------

function startChat(conversation, role) {
  unlockSpeech();
  session = { conversation, role, history: [], userTurns: 0, busy: false };
  $('messages').replaceChildren();
  applyTextVisibility();

  // If others speak first in the original, open with those lines (no API call needed).
  const opening = [];
  for (const turn of conversation.turns) {
    if (turn.s === role) break;
    opening.push(turn);
  }
  if (!opening.length) return setStatus('Du beginnst. Halte das Mikrofon gedrückt oder tippe auf „Tipp“.');
  for (const turn of opening) addMessage(turn.s, turn.t);
  setStatus('Du bist dran. Halte das Mikrofon gedrückt.');
  say(...opening);
  session.history.push(
    { role: 'user', parts: [{ text: '(Start)' }] },
    { role: 'model', parts: [{ text: JSON.stringify({ heard: '', speaker: opening.at(-1).s, reply: opening.map((t) => t.t).join(' '), correction: '' }) }] },
  );
}

function say(...turns) {
  const cast = castVoices(rolesOf(session.conversation));
  const fallback = cast.get(rolesOf(session.conversation).find((r) => r !== session.role));
  const loading = `🔊 ${turns[0].s} spricht …`;
  const before = $('status').textContent;
  setStatus(loading);
  speak(turns.map((t) => ({ text: t.t, voice: cast.get(t.s) ?? fallback })), {
    key: settings.key,
    rate: settings.rate,
    // Once the sound is over or replaced, give the status line back.
  }).then(() => { if ($('status').textContent === loading) setStatus(before); });
}

function addMessage(speaker, text, { mine = false } = {}) {
  const words = el('span', { textContent: text, onclick: () => words.classList.toggle('shown') });
  const name = el('b', { textContent: speaker });
  if (!mine) name.append(el('button', { textContent: '🔊', ariaLabel: 'Nochmal hören', onclick: () => say({ s: speaker, t: text }) }));
  const bubble = el('div', { className: mine ? 'msg me' : 'msg' }, name, words);
  $('messages').append(bubble);
  $('messages').scrollTop = $('messages').scrollHeight;
  return bubble;
}

const setStatus = (text) => ($('status').textContent = text);

function setBusy(busy) {
  if (session) session.busy = busy;
  $('mic').disabled = busy;
}

// Every recording gets its own bubble at once, which then shows what was understood.
async function send(recording) {
  const current = session;
  setBusy(true);
  setStatus('Einen Moment …');
  const attempt = addMessage(current.role, '… wird erkannt', { mine: true });
  const words = attempt.querySelector('span');
  try {
    const userEntry = { role: 'user', parts: [recording] };
    const answer = await ask([...current.history, userEntry], systemPrompt(current.conversation, current.role));
    if (session !== current) return; // user left the chat meanwhile
    const { heard, correction } = answer;
    words.textContent = heard || '(nicht verstanden, bitte noch einmal)';
    if (heard) {
      if (correction) attempt.append(el('span', { className: 'tip', textContent: `✏️ ${correction}` }));
      current.userTurns++;
    }
    addMessage(answer.speaker, answer.reply);
    setStatus('');
    say({ s: answer.speaker, t: answer.reply });
    // Keep the transcript in the history, not the audio, to stay small.
    current.history.push(
      { role: 'user', parts: [{ text: heard || '(unverständlich)' }] },
      { role: 'model', parts: [{ text: JSON.stringify(answer) }] },
    );
  } catch (error) {
    if (session !== current) return;
    words.textContent = '(nicht gesendet)';
    setStatus(error.message);
  } finally {
    if (session === current) setBusy(false);
  }
}

async function ask(contents, instruction) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${settings.model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] },
      contents,
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA },
    }),
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    if (response.status === 429) throw new Error('Gratis-Limit erreicht. Warte kurz oder wähle ein anderes Modell.');
    throw new Error(`Gemini-Fehler ${response.status}: ${error?.message ?? ''}`);
  }
  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  if (!text) throw new Error('Keine Antwort bekommen. Bitte noch einmal.');
  return JSON.parse(text);
}

function needKey() {
  if (settings.key) return false;
  openSettings();
  return true;
}

// Push to talk: hold the microphone while speaking, let go to send.
let press = null; // { since } while the button is held down
let starting = false; // the browser is still opening the microphone

async function holdStart() {
  if (press || starting || session.busy || needKey()) return;
  const mine = (press = { since: Date.now() });
  unlockSpeech();
  stopSpeaking();
  $('mic').classList.add('recording');
  setStatus('Ich höre zu … zum Senden loslassen.');
  starting = true;
  try {
    await startRecording();
    if (press !== mine) cancelRecording(); // let go before the microphone was ready
  } catch {
    holdCancel();
    setStatus('Kein Mikrofon-Zugriff. Bitte im Browser erlauben.');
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
    await send({ inlineData: { mimeType: 'audio/wav', data } });
  } catch {
    setStatus('Die Aufnahme hat nicht geklappt. Bitte noch einmal.');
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
  setStatus(line ? `Im Original: „${line.t}“` : 'Der Originaldialog ist zu Ende. Sprich frei!');
};

$('restart').onclick = () => {
  holdCancel();
  setBusy(false);
  startChat(session.conversation, session.role);
};

function applyTextVisibility() {
  $('messages').classList.toggle('hide-text', !settings.showText);
  $('toggle-text').textContent = settings.showText ? 'Text verbergen' : 'Text zeigen';
}

$('toggle-text').onclick = () => {
  localStorage.setItem('showText', settings.showText ? 'no' : 'yes');
  document.querySelectorAll('.shown').forEach((n) => n.classList.remove('shown'));
  applyTextVisibility();
};

// ---------- settings ----------

function openSettings() {
  $('key').value = settings.key;
  $('model').value = settings.model;
  $('rate').value = settings.rate;
  $('settings').showModal();
}
$('open-settings').onclick = openSettings;
$('settings').addEventListener('close', () => {
  localStorage.setItem('key', $('key').value.trim());
  localStorage.setItem('model', $('model').value);
  localStorage.setItem('rate', $('rate').value);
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
    return notice('Keine Verbindung. Bitte lade die Seite neu.');
  }
  if (response.status === 401) {
    $('unlock').hidden = false;
    $('search').hidden = true;
    return notice(password ? 'Falsches Passwort.' : 'Bitte gib das Passwort ein.');
  }
  // A clone of the public repo has no course data, only the examples.
  const usesSamples = response.status === 404;
  if (usesSamples) response = await fetch('samples.json');
  if (!response.ok) return notice(`Dialoge konnten nicht geladen werden (${response.status}).`);
  conversations = await response.json();
  $('unlock').hidden = true;
  $('search').hidden = false;
  notice(usesSamples ? 'Das sind Beispieldialoge.' : '');
  renderGrid();
  search();
}

$('unlock').onsubmit = (event) => {
  event.preventDefault();
  localStorage.setItem('password', $('password').value);
  load();
};

$('search').oninput = search;
history.replaceState('home', '');
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
