// Recording: MediaRecorder -> 16 kHz mono WAV, so iOS and Android send the same format.
// Playback: the phone's built-in German voice (free, no API calls).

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

// iOS only allows speech after it has been triggered once by a tap.
export function unlockSpeech() {
  speechSynthesis.speak(new SpeechSynthesisUtterance(''));
}

export function speak(text, { rate = 0.9, voiceIndex = 0 } = {}) {
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = rate;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('de'));
  if (voices.length) utterance.voice = voices[voiceIndex % voices.length];
  utterance.pitch = 1 + (voiceIndex % 3) * 0.15;
  speechSynthesis.speak(utterance);
}
