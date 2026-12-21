// Recording: MediaRecorder -> 16 kHz mono WAV, so iOS and Android send the same format.
// Playback: Gemini's speech model for natural voices (free tier), with the
// phone's built-in German voice as the fallback when that is not available.

import { countRequest } from './usage.js';

let recorder, chunks, stream;

export async function startRecording() {
  stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.start();
}

export function isRecording() {
  return recorder?.state === 'recording';
}

export async function stopRecording() {
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));
  recorder.stop();
  await stopped;
  cancelRecording();
  return toWavBase64(new Blob(chunks, { type: recorder.mimeType }));
}

export function cancelRecording() {
  if (isRecording()) recorder.stop();
  stream?.getTracks().forEach((t) => t.stop());
}

async function toWavBase64(blob) {
  const context = new AudioContext();
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  context.close();
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));

  const bytes = new Uint8Array(view.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Short rising "blip" that confirms your recording was sent.
export function releaseSound() {
  player ??= new AudioContext();
  player.resume();
  const now = player.currentTime;
  const tone = player.createOscillator();
  const volume = player.createGain();
  tone.frequency.setValueAtTime(520, now);
  tone.frequency.exponentialRampToValueAtTime(1040, now + 0.12);
  volume.gain.setValueAtTime(0.15, now);
  volume.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  tone.connect(volume).connect(player.destination);
  tone.start(now);
  tone.stop(now + 0.2);
}

const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']; // separate quotas
const cache = new Map(); // replaying a line must not cost another request
let player, source, turn = 0;

// iOS only allows sound that was first started by a tap.
export function unlockSpeech() {
  speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  player ??= new AudioContext();
  player.resume();
}

export function stopSpeaking() {
  turn++;
  speechSynthesis.cancel();
  source?.stop();
  source = null;
}

// lines: [{ text, voice: { name, gender } }], spoken one after the other.
export async function speak(lines, { key, rate = 0.9, onSound = () => {} } = {}) {
  stopSpeaking();
  const mine = turn;
  for (const { text, voice } of lines) {
    let buffer;
    try {
      if (!key) throw new Error('no key');
      buffer = await synthesize(text, voice.name, rate, key);
    } catch {
      if (mine !== turn) return;
      onSound();
      await deviceVoice(text, voice.gender, rate);
      if (mine !== turn) return;
      continue;
    }
    if (mine !== turn) return; // something newer is playing, or the user left
    onSound();
    await play(buffer);
    if (mine !== turn) return;
  }
}

async function synthesize(text, voice, rate, key) {
  const style = rate < 0.85 ? 'warm and friendly, slow and very clear' : 'warm, friendly and natural, clear';
  const id = `${voice}|${style}|${text}`;
  if (cache.has(id)) return cache.get(id);
  let response;
  for (const model of TTS_MODELS) {
    response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model,
        input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.ok || response.status === 429) countRequest('gemini', { model, limited: !response.ok });
    if (![404, 429, 500, 503].includes(response.status)) break;
  }
  if (!response.ok) throw new Error(`TTS ${response.status}`);
  const { steps = [] } = await response.json();
  const audio = steps.filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? []).filter((c) => c.type === 'audio').at(-1);
  const bytes = Uint8Array.from(atob(audio.data), (c) => c.charCodeAt(0)); // a WAV file
  player ??= new AudioContext();
  const buffer = await player.decodeAudioData(bytes.buffer);
  cache.set(id, buffer);
  return buffer;
}

// A browser that blocks or loses the sound may never report its end.
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function play(buffer) {
  await player.resume(); // iOS pauses it after the microphone was used
  source = player.createBufferSource();
  source.buffer = buffer;
  source.connect(player.destination);
  const ended = new Promise((resolve) => (source.onended = resolve));
  source.start();
  await Promise.race([ended, wait(buffer.duration + 2)]);
}

function deviceVoice(text, gender, rate) {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = rate;
  const german = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('de'));
  const names = gender === 'male' ? /markus|yannick|martin|conrad|\bmale$/i : /anna|petra|helena|katja|female$/i;
  utterance.voice = german.find((v) => names.test(v.name)) ?? german[0] ?? null;
  utterance.pitch = gender === 'male' ? 0.85 : 1.1;
  const ended = new Promise((resolve) => (utterance.onend = utterance.onerror = resolve));
  speechSynthesis.speak(utterance);
  return Promise.race([ended, wait(3 + (text.length * 0.1) / rate)]);
}
