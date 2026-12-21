// German voices from Piper, running on the phone itself. The files are
// downloaded once (about 160 MB) and kept in the browser's cache.

const VOICE_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE';
const PHONEMIZER = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';

export const CACHE = 'piper-voices';
export const VOICES = {
  male: `${VOICE_BASE}/thorsten/medium/de_DE-thorsten-medium.onnx`,
  female: `${VOICE_BASE}/kerstin/medium/de_DE-kerstin-medium.onnx`,
};
export const PHONEMIZER_FILES = { wasm: `${PHONEMIZER}.wasm`, data: `${PHONEMIZER}.data` };
const FILES = [
  PHONEMIZER_FILES.wasm, PHONEMIZER_FILES.data,
  ...Object.values(VOICES).flatMap((url) => [url, `${url}.json`]),
];

export async function voicesReady() {
  const cache = await caches.open(CACHE);
  return (await Promise.all(FILES.map((url) => cache.match(url)))).every(Boolean);
}

export async function downloadVoices(onProgress) {
  navigator.storage?.persist?.(); // ask the browser not to throw the files away
  const cache = await caches.open(CACHE);
  const total = 160e6;
  let loaded = 0;
  for (const url of FILES) {
    const saved = await cache.match(url);
    if (saved) { loaded += (await saved.blob()).size; continue; }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Download ${response.status}`);
    const reader = response.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress(Math.min(99, Math.round((loaded / total) * 100)));
    }
    await cache.put(url, new Response(new Blob(chunks)));
  }
}

// Speech is computed in a worker so that the screen keeps moving.
let worker;
const waiting = new Map();
let count = 0;

export function synthesize(text, gender, rate) {
  if (!worker) {
    worker = new Worker('piper-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      data.wav ? job?.resolve(data.wav) : job?.reject(new Error(data.error));
    };
    worker.onerror = () => {
      waiting.forEach((job) => job.reject(new Error('Sprachausgabe abgebrochen')));
      waiting.clear();
      worker = null;
    };
  }
  const id = ++count;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, text, gender, rate });
  });
}
