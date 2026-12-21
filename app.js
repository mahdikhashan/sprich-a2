import { systemPrompt, SCHEMA, LESSONS } from './prompt.js';
import { usage, countRequest, cloudflareLeft, CLOUDFLARE_DAILY } from './usage.js';
import { voicesReady, downloadVoices } from './piper.js';
import { castVoices } from './voices.js';
import { startRecording, stopRecording, cancelRecording, isRecording, speak, stopSpeaking, unlockSpeech, releaseSound } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// An icon from icons/ui.svg.
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `icons/ui.svg#${name}`);
  svg.append(use);
  return svg;
}

const settings = {
  get provider() { return localStorage.getItem('provider') ?? 'cloudflare'; },
  get key() { return localStorage.getItem('key') ?? ''; },
  get model() {
    const saved = localStorage.getItem('model');
    return saved && saved !== 'gemini-flash-latest' ? saved : 'gemini-3.5-flash-lite';
  },
  get rate() { return Number(localStorage.getItem('rate') ?? 0.9); },
  get voice() { return localStorage.getItem('voice') ?? 'piper'; },
  get wholeDialogue() { return localStorage.getItem('wholeDialogue') === 'yes'; },
};

let conversations = [];
let currentLesson = null;
let current = null; // the conversation being set up
let session = null; // { conversation, role, history, userTurns, busy }

// ---------- screens ----------
// home (lesson grid) -> lesson (its dialogues) -> setup (pick a role) -> chat.
// Each step is a browser history entry, so the phone's back button works too.

function show(screen) {
  for (const id of ['welcome', 'home', 'lesson', 'setup', 'chat']) $(id).hidden = id !== screen;
  $('back').hidden = screen === 'home' || screen === 'welcome';
  $('toggle-text').hidden = screen !== 'chat';
  $('open-settings').hidden = screen !== 'home';
  $('title').textContent = {
    welcome: 'Willkommen',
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
  hush();
  setBusy(false);
  session = null;
  const screen = event.state ?? 'home';
  // A chat cannot be resumed with "forward", so show its role choice instead.
  show(screen === 'chat' ? 'setup' : screen);
  renderUsage();
};

$('back').onclick = () => history.back();

const rolesOf = (c) => [...new Set(c.turns.map((t) => t.s))];

// Items appear one after the other.
function stagger(node, i) {
  node.style.setProperty('--i', Math.min(i, 12));
  return node;
}

function dialogueButton(c, prefix = '') {
  return el('button', { className: 'item', onclick: () => openSetup(c) },
    `${prefix}${c.title} · ${rolesOf(c).join(', ')}`,
    el('small', { textContent: c.turns[0].t }));
}

function renderGrid() {
  renderUsage();
  const lessons = [...new Set(conversations.map((c) => c.lesson))].sort((a, b) => a - b);
  $('grid').replaceChildren(...lessons.map((lesson, i) => {
    const count = conversations.filter((c) => c.lesson === lesson).length;
    return stagger(el('button', { className: 'tile', onclick: () => openLesson(lesson) },
      el('span', { className: 'badge' }, icon(LESSONS[lesson]?.icon ?? 'message-circle')),
      el('strong', { textContent: lesson }),
      el('span', { textContent: LESSONS[lesson]?.title ?? 'Lektion' }),
      el('small', { textContent: count === 1 ? '1 Dialog' : `${count} Dialoge` })), i);
  }));
}

function openLesson(lesson) {
  currentLesson = lesson;
  $('theme').replaceChildren(...(LESSONS[lesson] ? [icon(LESSONS[lesson].icon), ` ${LESSONS[lesson].title}`] : []));
  $('list').replaceChildren(...conversations.filter((c) => c.lesson === lesson).map((c, i) => stagger(dialogueButton(c), i)));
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
  $('preview').replaceChildren(...conversation.turns.map((turn) =>
    el('p', {}, el('b', { textContent: `${turn.s}: ` }), turn.t)));
  $('setup').scrollTop = 0;
  go('setup');
}

// ---------- chat ----------

function startChat(conversation, role) {
  unlockSpeech();
  session = { conversation, role, history: [], userTurns: 0, busy: false };
  $('messages').replaceChildren();
  showDialogueToggle();

  // If others speak first in the original, open with those lines (no API call needed).
  const opening = [];
  for (const turn of conversation.turns) {
    if (turn.s === role) break;
    opening.push(turn);
  }
  for (const turn of opening) addMessage(turn.s, turn.t);
  renderUpcoming();
  if (!opening.length) return setStatus('Du fängst an. Halte das Mikrofon gedrückt und sprich. Hilfe bekommst du mit „Tipp“.');
  setStatus('Jetzt bist du dran. Halte das Mikrofon gedrückt und sprich.');
  say(...opening);
  session.history.push(
    { role: 'user', parts: [{ text: '(Start)' }] },
    { role: 'model', parts: [{ text: JSON.stringify({ heard: '', speaker: opening.at(-1).s, reply: opening.map((t) => t.t).join(' '), correction: '' }) }] },
  );
}

// Below the chat, in gray: what comes next in the book's dialogue.
function renderUpcoming() {
  const { turns } = session.conversation;
  // Everything before the learner's next line has been spoken already.
  let seen = 0;
  let from = turns.findIndex((t) => t.s === session.role && seen++ === session.userTurns);
  if (from === -1) from = turns.length;

  const rest = turns.slice(from);
  const nextOfEach = [rest.find((t) => t.s === session.role), rest.find((t) => t.s !== session.role)];
  const shown = settings.wholeDialogue ? rest : rest.filter((t) => nextOfEach.includes(t));
  const ghosts = shown.map((turn, i) => {
    const mine = turn.s === session.role;
    const words = el('span', { textContent: turn.t });
    return el('div', { className: `msg ghost${mine ? ' me' : ''}${i === 0 ? ' next' : ''}` },
      el('b', { textContent: i === 0 ? `${turn.s} · als Nächstes` : turn.s }), words);
  });
  if (!ghosts.length) {
    ghosts.push(el('p', { className: 'muted end', textContent: 'Der Dialog aus dem Buch ist zu Ende. Jetzt kannst du frei sprechen.' }));
  }
  $('upcoming').replaceChildren(...ghosts);
  ghosts[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// While another character talks, the mic shows a sound wave and cannot record.
let speech = 0; // counts what has been said, so that only the newest one unlocks the mic

function setSpeaking(on) {
  $('mic').classList.toggle('speaking', on);
  $('mic').disabled = on || Boolean(session?.busy);
}

function hush() {
  speech++;
  stopSpeaking();
  setSpeaking(false);
}

function say(...turns) {
  const cast = castVoices(rolesOf(session.conversation));
  const fallback = cast.get(rolesOf(session.conversation).find((r) => r !== session.role));
  const waiting = `${turns[0].s} spricht. Bitte warte kurz.`;
  const current = $('status').textContent;
  const before = current.endsWith('Bitte warte kurz.') ? '' : current;
  const mine = ++speech;
  holdCancel();
  setSpeaking(true);
  setStatus(waiting);
  speak(turns.map((t) => ({ text: t.t, voice: cast.get(t.s) ?? fallback })), {
    rate: settings.rate,
  }).finally(() => {
    if (mine !== speech) return;
    setSpeaking(false);
    if ($('status').textContent === waiting) setStatus(before);
  });
}

function addMessage(speaker, text, { mine = false } = {}) {
  const words = el('span', { textContent: text });
  const name = el('b', { textContent: speaker });
  if (!mine) name.append(el('button', { ariaLabel: 'Nochmal hören', onclick: () => say({ s: speaker, t: text }) }, icon('volume-2')));
  const bubble = el('div', { className: mine ? 'msg me' : 'msg' }, name, words);
  $('messages').append(bubble);
  bubble.scrollIntoView({ block: 'nearest' });
  return bubble;
}

const setStatus = (text) => ($('status').textContent = text);

function setBusy(busy) {
  if (session) session.busy = busy;
  $('mic').disabled = busy || $('mic').classList.contains('speaking');
}

// Every recording gets its own bubble at once, which then shows what was understood.
async function send(recording) {
  const current = session;
  setBusy(true);
  setStatus('Bitte warte kurz …');
  const attempt = addMessage(current.role, '… wird erkannt', { mine: true });
  const words = attempt.querySelector('span');
  const typing = el('div', { className: 'msg typing', ariaLabel: 'Antwort kommt' }, el('i'), el('i'), el('i'));
  $('messages').append(typing);
  // Keep the gray lines in view while waiting.
  ($('upcoming').firstElementChild ?? typing).scrollIntoView({ block: 'nearest' });
  try {
    const userEntry = { role: 'user', parts: [recording] };
    const fallbackSpeaker = rolesOf(current.conversation).find((r) => r !== current.role);
    const answer = await converse([...current.history, userEntry], systemPrompt(current.conversation, current.role), fallbackSpeaker);
    if (session !== current) return; // user left the chat meanwhile
    const { heard, correction } = answer;
    words.textContent = heard || '(nicht verstanden, bitte noch einmal)';
    if (heard) {
      if (correction) attempt.append(el('span', { className: 'tip' }, icon('pencil'), ` ${correction}`));
      current.userTurns++;
    }
    typing.remove();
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
    renderUsage();
    typing.remove();
    if (session === current) {
      renderUpcoming();
      setBusy(false);
    }
  }
}

// Each model has its own free quota, so when one is used up or overloaded
// the next one is tried. The model chosen in the settings goes first.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'];

// The chosen provider goes first; the other one is the backup.
async function converse(contents, instruction, speaker) {
  const cloudflare = () => askCloudflare(contents, instruction, speaker);
  const gemini = () => ask(contents, instruction);
  const [first, second] = settings.provider === 'gemini' ? [gemini, cloudflare] : [cloudflare, gemini];
  try {
    if (first === gemini && !settings.key) throw new Error('Bitte gib in den Einstellungen deinen Schlüssel für Gemini ein.');
    return await first();
  } catch (error) {
    if (second === gemini && !settings.key) throw error;
    try {
      return await second();
    } catch {
      throw error; // report the problem of the provider the user chose
    }
  }
}

// Cloudflare runs behind the app's own function (api/chat.js).
async function askCloudflare(contents, instruction, speaker) {
  const schema = {
    type: 'object',
    properties: Object.fromEntries(Object.keys(SCHEMA.properties).map((k) => [k, { type: 'string' }])),
    required: SCHEMA.required,
  };
  const messages = contents.slice(0, -1).map((c) => ({
    role: c.role === 'model' ? 'assistant' : 'user',
    content: c.parts[0].text,
  }));
  const response = await fetch('api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-app-password': encodeURIComponent(localStorage.getItem('password') ?? '') },
    body: JSON.stringify({ system: instruction, messages, audio: contents.at(-1).parts[0].inlineData.data, speaker, schema }),
  });
  if (response.status === 429) {
    countRequest('cloudflare', { limited: true });
    throw new Error('Bei Cloudflare ist für heute nichts mehr frei.');
  }
  if (!response.ok) throw new Error('Cloudflare funktioniert gerade nicht. Vielleicht ist es noch nicht eingerichtet.');
  const { neurons, ...answer } = await response.json();
  countRequest('cloudflare', { neurons });
  return answer;
}

async function ask(contents, instruction) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: instruction }] },
    contents,
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA },
  });
  let failure;
  for (const model of new Set([settings.model, ...MODELS])) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
      body,
    });
    if (response.ok) {
      countRequest('gemini', { model });
      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
      if (!text) throw new Error('Es ist keine Antwort gekommen. Bitte versuch es noch einmal.');
      return JSON.parse(text);
    }
    const { error } = await response.json().catch(() => ({}));
    failure = { status: response.status, message: error?.message ?? '' };
    if (failure.status === 429) countRequest('gemini', { model, limited: true });
    // A wrong key or a bad request fails the same way everywhere.
    if (![404, 429, 500, 502, 503, 504].includes(failure.status)) break;
  }
  if (failure.status === 429) throw new Error('Im Moment ist bei allen Modellen nichts mehr frei. Bitte versuch es später noch einmal.');
  if (failure.status >= 500) throw new Error('Gemini hat gerade zu viel zu tun. Bitte versuch es gleich noch einmal.');
  throw new Error(`Bei Gemini gibt es ein Problem (Fehler ${failure.status}). Bitte prüf deinen Schlüssel.`);
}

// Only Gemini needs a key in the app; Cloudflare's token stays in Vercel.
function needKey() {
  if (settings.provider === 'cloudflare' || settings.key) return false;
  openSettings();
  return true;
}

// Push to talk: hold the microphone while speaking, let go to send.
let press = null; // { since } while the button is held down
let starting = false; // the browser is still opening the microphone

async function holdStart() {
  if (press || starting || session.busy || $('mic').disabled || needKey()) return;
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
    await send({ inlineData: { mimeType: 'audio/wav', data } });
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
  setStatus(line ? `Im Buch heißt es: „${line.t}“` : 'Der Dialog aus dem Buch ist zu Ende. Jetzt kannst du frei sprechen.');
};

$('restart').onclick = () => {
  holdCancel();
  hush();
  setBusy(false);
  startChat(session.conversation, session.role);
};

// One button: the whole rest of the dialogue in gray, or only the next lines.
function showDialogueToggle() {
  $('toggle-text').setAttribute('aria-pressed', settings.wholeDialogue);
}

$('toggle-text').onclick = () => {
  localStorage.setItem('wholeDialogue', settings.wholeDialogue ? 'no' : 'yes');
  showDialogueToggle();
  renderUpcoming();
};

// ---------- usage ----------

function renderUsage() {
  const cloudflare = usage('cloudflare');
  const gemini = usage('gemini');
  const left = cloudflareLeft();
  $('cf-bar').value = left;
  $('cf-usage').textContent = cloudflare.limited
    ? 'Für heute ist nichts mehr frei. Um 00:00 Uhr (UTC) geht es wieder.'
    : `Noch etwa ${left} % frei. Verbraucht: ungefähr ${Math.round(cloudflare.neurons)} von ${CLOUDFLARE_DAILY} Einheiten. Antworten heute: ${cloudflare.requests}. Um 00:00 Uhr (UTC) beginnt alles neu.`;
  const models = Object.entries(gemini.models).map(([model, m]) =>
    el('li', { textContent: `${model}: ${m.requests}-mal benutzt${m.limited ? ' (nichts mehr frei)' : ''}` }));
  $('gemini-usage').replaceChildren(...(models.length ? models : [el('li', { textContent: 'Heute noch nicht benutzt.' })]));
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

// One question per page. The key is only asked for when Gemini is chosen.
let step = 'ai';

const steps = () => (new FormData($('welcome-form')).get('provider') === 'gemini' ? ['ai', 'key', 'voice'] : ['ai', 'voice']);

function showStep(name) {
  step = name;
  document.querySelectorAll('[data-step]').forEach((part) => (part.hidden = part.dataset.step !== name));
  $('welcome-back').hidden = name === 'ai';
  $('welcome-next').textContent = name === 'voice' ? "Los geht's" : 'Weiter';
  $('welcome-status').textContent = '';
}

function welcome() {
  $('welcome-key').value = settings.key;
  show('welcome');
  showStep('ai');
}

function finishWelcome() {
  localStorage.setItem('onboarded', 'yes');
  show('home');
  offerVoices();
}

$('welcome-back').onclick = () => showStep(steps()[steps().indexOf(step) - 1]);

let downloading = false;
$('welcome-form').onsubmit = async (event) => {
  event.preventDefault();
  if (downloading) return finishWelcome(); // the download goes on in the background

  if (step === 'key' && !$('welcome-key').value.trim()) {
    $('welcome-status').textContent = 'Bitte gib deinen Schlüssel ein.';
    return;
  }
  if (step !== 'voice') return showStep(steps()[steps().indexOf(step) + 1]);

  const form = new FormData($('welcome-form'));
  localStorage.setItem('provider', form.get('provider'));
  if (form.get('provider') === 'gemini') localStorage.setItem('key', $('welcome-key').value.trim());
  localStorage.setItem('voice', form.get('voice'));
  if (form.get('voice') === 'device' || (await voicesReady())) return finishWelcome();

  downloading = true;
  $('welcome-back').hidden = true;
  $('welcome-next').textContent = 'Schon anfangen';
  const done = await loadVoices();
  downloading = false;
  if (localStorage.getItem('onboarded')) return;
  if (done) return finishWelcome();
  $('welcome-back').hidden = false;
  $('welcome-next').textContent = 'Noch einmal';
};

// ---------- settings ----------

function openSettings() {
  $('key').value = settings.key;
  $('provider').value = settings.provider;
  $('model').value = settings.model;
  $('voice').value = settings.voice;
  $('rate').value = settings.rate;
  renderUsage();
  $('settings').showModal();
}
$('open-settings').onclick = openSettings;
$('settings').addEventListener('close', () => {
  localStorage.setItem('key', $('key').value.trim());
  localStorage.setItem('provider', $('provider').value);
  localStorage.setItem('model', $('model').value);
  localStorage.setItem('voice', $('voice').value);
  offerVoices();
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
    return notice('Du hast keine Internetverbindung. Bitte lade die Seite noch einmal.');
  }
  if (response.status === 401) {
    $('unlock').hidden = false;
    $('search').hidden = true;
    return notice(password ? 'Das Passwort ist leider falsch.' : 'Bitte gib das Passwort ein.');
  }
  // A clone of the public repo has no course data, only the examples.
  const usesSamples = response.status === 404;
  if (usesSamples) response = await fetch('samples.json');
  if (!response.ok) return notice(`Die Dialoge konnten nicht geladen werden (${response.status}).`);
  conversations = await response.json();
  $('unlock').hidden = true;
  $('search').hidden = false;
  notice(usesSamples ? 'Das sind nur Beispiele, nicht die Dialoge aus dem Buch.' : '');
  renderGrid();
  search();
  if (!localStorage.getItem('onboarded')) welcome();
}

$('unlock').onsubmit = (event) => {
  event.preventDefault();
  localStorage.setItem('password', $('password').value);
  load();
};

$('search').oninput = search;
offerVoices();
history.replaceState('home', '');
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
