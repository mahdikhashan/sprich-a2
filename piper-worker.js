// Text -> sound ids (eSpeak) -> audio (Piper model), off the main thread.
import * as ortModule from './vendor/piper/ort.wasm.min.js';
import { createPiperPhonemize } from './vendor/piper/phonemize.js';
import { CACHE, VOICES, PHONEMIZER_FILES } from './piper.js';

const ort = ortModule.default ?? ortModule;
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./vendor/piper/', import.meta.url).href;

async function cached(url) {
  const response = await (await caches.open(CACHE)).match(url);
  if (!response) throw new Error('Stimme nicht geladen');
  return response;
}

// Only one voice is held in memory; two would be too much for some phones.
let loaded = {};
async function load(gender) {
  if (loaded.gender !== gender) {
    await loaded.session?.release();
    loaded = {};
    const url = VOICES[gender];
    const config = await (await cached(`${url}.json`)).json();
    const session = await ort.InferenceSession.create(await (await cached(url)).arrayBuffer(), { executionProviders: ['wasm'] });
    loaded = { gender, config, session };
  }
  return loaded;
}

let phonemizerFiles;
async function phonemes(text, voice) {
  phonemizerFiles ??= {
    wasm: URL.createObjectURL(new Blob([await (await cached(PHONEMIZER_FILES.wasm)).blob()], { type: 'application/wasm' })),
    data: URL.createObjectURL(await (await cached(PHONEMIZER_FILES.data)).blob()),
  };
  let output = '';
  const module = await createPiperPhonemize({
    print: (line) => (output += line),
    printErr: () => {},
    locateFile: (name) => (name.endsWith('.wasm') ? phonemizerFiles.wasm : name.endsWith('.data') ? phonemizerFiles.data : name),
  });
  module.callMain(['-l', voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
  return JSON.parse(output).phoneme_ids;
}

function toWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return view.buffer;
}

async function speak({ text, gender, rate }) {
  const { config, session } = await load(gender);
  const ids = await phonemes(text.trim(), config.espeak.voice);
  const { noise_scale, length_scale, noise_w } = config.inference;
  const { output } = await session.run({
    input: new ort.Tensor('int64', ids, [1, ids.length]),
    input_lengths: new ort.Tensor('int64', [ids.length]),
    scales: new ort.Tensor('float32', [noise_scale, length_scale / rate, noise_w]),
  });
  return toWav(output.data, config.audio.sample_rate);
}

// One request after the other.
let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      const wav = await speak(data);
      postMessage({ id: data.id, wav }, [wav]);
    } catch (error) {
      postMessage({ id: data.id, error: String(error?.message ?? error) });
    }
  });
};
