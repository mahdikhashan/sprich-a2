import { systemPrompt, SCHEMA } from './prompt.js';
import { startRecording, stopRecording, cancelRecording, isRecording, speak, unlockSpeech } from './audio.js';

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
let session = null; // { conversation, role, history, userTurns, busy }

// ---------- screens ----------

function show(screen) {
  for (const id of ['home', 'setup', 'chat']) $(id).hidden = id !== screen;
  $('back').hidden = screen === 'home';
  $('toggle-text').hidden = screen !== 'chat';
  if (screen === 'home') $('title').textContent = 'Sprich A2';
}

function goHome() {
  cancelRecording();
  speechSynthesis.cancel();
  session = null;
  show('home');
}

function renderList() {
  const query = $('search').value.toLowerCase();
  const list = $('list');
  list.replaceChildren();
  let lesson;
  for (const c of conversations) {
    const roles = [...new Set(c.turns.map((t) => t.s))].join(', ');
    const haystack = `${c.title} ${roles} ${c.turns.map((t) => t.t).join(' ')}`.toLowerCase();
    if (query && !haystack.includes(query)) continue;
    if (c.lesson !== lesson) {
      lesson = c.lesson;
      list.append(el('h2', { textContent: `Lektion ${lesson}` }));
    }
    list.append(el('button', { className: 'item', onclick: () => openSetup(c) },
      `${c.title} · ${roles}`,
      el('small', { textContent: c.turns[0].t })));
  }
}

function openSetup(conversation) {
  $('title').textContent = `L${conversation.lesson} · ${conversation.title}`;
  const roles = [...new Set(conversation.turns.map((t) => t.s))];
  $('roles').replaceChildren(...roles.map((role) =>
    el('button', { textContent: role, onclick: () => startChat(conversation, role) })));
  $('preview').replaceChildren(el('p', { textContent: `${conversation.turns[0].s}: „${conversation.turns[0].t}“ …` }));
  show('setup');
}

// ---------- chat ----------

function startChat(conversation, role) {
  unlockSpeech();
  session = { conversation, role, history: [], userTurns: 0, busy: false };
  $('messages').replaceChildren();
  show('chat');
  applyTextVisibility();
  setStatus('Tippe auf das Mikrofon und sprich.');

  // If others speak first in the original, open with those lines (no API call needed).
  const opening = [];
  for (const turn of conversation.turns) {
    if (turn.s === role) break;
    opening.push(turn);
  }
  if (!opening.length) return setStatus('Du beginnst. Tippe auf das Mikrofon oder auf „Tipp“.');
  for (const turn of opening) addMessage(turn.s, turn.t);
  say(opening.map((t) => t.t).join(' '), opening[0].s);
  session.history.push(
    { role: 'user', parts: [{ text: '(Start)' }] },
    { role: 'model', parts: [{ text: JSON.stringify({ heard: '', speaker: opening.at(-1).s, reply: opening.map((t) => t.t).join(' '), correction: '' }) }] },
  );
}

function say(text, speaker) {
  const speakers = [...new Set(session.conversation.turns.map((t) => t.s))];
  speak(text, { rate: settings.rate, voiceIndex: Math.max(0, speakers.indexOf(speaker)) });
}

function addMessage(speaker, text, { mine = false, correction = '' } = {}) {
  const words = el('span', { textContent: text, onclick: () => words.classList.toggle('shown') });
  const name = el('b', { textContent: speaker });
  if (!mine) name.append(el('button', { textContent: '🔊', ariaLabel: 'Nochmal hören', onclick: () => say(text, speaker) }));
  const bubble = el('div', { className: mine ? 'msg me' : 'msg' }, name, words);
  if (correction) bubble.append(el('span', { className: 'tip', textContent: `✏️ ${correction}` }));
  $('messages').append(bubble);
  $('messages').scrollTop = $('messages').scrollHeight;
  return bubble;
}

const setStatus = (text) => ($('status').textContent = text);

function setBusy(busy) {
  if (session) session.busy = busy;
  $('mic').disabled = busy;
  $('text').disabled = busy;
}

async function send(part) {
  const current = session;
  setBusy(true);
  setStatus('Einen Moment …');
  try {
    const userEntry = { role: 'user', parts: [part] };
    const answer = await ask([...current.history, userEntry], systemPrompt(current.conversation, current.role));
    if (session !== current) return; // user left the chat meanwhile
    const heard = part.text ?? answer.heard;
    if (heard) {
      addMessage(current.role, heard, { mine: true, correction: answer.correction });
      current.userTurns++;
    }
    addMessage(answer.speaker, answer.reply);
    say(answer.reply, answer.speaker);
    // Keep the transcript in the history, not the audio, to stay small.
    current.history.push(
      { role: 'user', parts: [{ text: heard || '(unverständlich)' }] },
      { role: 'model', parts: [{ text: JSON.stringify(answer) }] },
    );
    setStatus('');
  } catch (error) {
    if (session === current) setStatus(error.message);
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

$('mic').onclick = async () => {
  if (needKey() || session.busy) return;
  unlockSpeech();
  if (!isRecording()) {
    speechSynthesis.cancel();
    try {
      await startRecording();
      $('mic').classList.add('recording');
      setStatus('Ich höre zu … tippe noch einmal zum Senden.');
    } catch {
      setStatus('Kein Mikrofon-Zugriff. Bitte erlauben oder tippen.');
    }
    return;
  }
  $('mic').classList.remove('recording');
  try {
    const data = await stopRecording();
    await send({ inlineData: { mimeType: 'audio/wav', data } });
  } catch {
    setStatus('Die Aufnahme hat nicht geklappt. Bitte noch einmal.');
  }
};

$('type').onsubmit = (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (!text || session.busy || needKey()) return;
  unlockSpeech();
  $('text').value = '';
  send({ text });
};

$('hint').onclick = () => {
  const lines = session.conversation.turns.filter((t) => t.s === session.role);
  const line = lines[session.userTurns];
  setStatus(line ? `Im Original: „${line.t}“` : 'Der Originaldialog ist zu Ende. Sprich frei!');
};

$('restart').onclick = () => {
  cancelRecording();
  $('mic').classList.remove('recording');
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

$('back').onclick = () => {
  $('mic').classList.remove('recording');
  setBusy(false);
  goHome();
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

function valid(list) {
  return Array.isArray(list) && list.length > 0 && list.every((c) =>
    typeof c.title === 'string' && Array.isArray(c.turns) && c.turns.length > 0 &&
    c.turns.every((t) => typeof t.s === 'string' && typeof t.t === 'string'));
}

$('import').onchange = async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  notice('Lese Datei …');
  try {
    let list;
    if (file.name.toLowerCase().endsWith('.json')) {
      list = JSON.parse(await file.text());
    } else {
      const [pdfjs, { parsePdf }] = await Promise.all([import('./vendor/pdf.min.mjs'), import('./parser.js')]);
      pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
      list = await parsePdf(pdfjs, new Uint8Array(await file.arrayBuffer()));
    }
    if (!valid(list)) throw new Error('keine Dialoge gefunden');
    localStorage.setItem('conversations', JSON.stringify(list));
    conversations = list;
    renderList();
    notice(`${list.length} Dialoge importiert. Sie bleiben nur auf diesem Gerät.`);
  } catch (error) {
    notice(`Import fehlgeschlagen: ${error.message}`);
  }
};

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

async function load() {
  const stored = localStorage.getItem('conversations');
  if (stored) {
    conversations = JSON.parse(stored);
  } else {
    conversations = await (await fetch('samples.json')).json();
    notice('Das sind Beispieldialoge. Importiere dein Transkript-PDF, um mit dem Kursbuch zu üben.');
  }
  renderList();
}

$('search').oninput = renderList;
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
