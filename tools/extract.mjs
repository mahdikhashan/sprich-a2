// Turns a transcript PDF into conversations and adds them to the data file.
// Usage: node tools/extract.mjs <transcripts.pdf> <A1|A2> [data/conversations.json]
// Conversations of the same level that are already in the file are replaced.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as pdfjs from '../vendor/pdf.min.mjs';
import { parsePdf } from '../parser.js';

const [input, level, output = 'data/conversations.json'] = process.argv.slice(2);
if (!input || !/^[AB][12]$/.test(level ?? '')) {
  console.error('Usage: node tools/extract.mjs <transcripts.pdf> <A1|A2> [output.json]');
  process.exit(1);
}
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
const added = (await parsePdf(pdfjs, new Uint8Array(readFileSync(input))))
  .map((c) => ({ ...c, id: `${level}-${c.id}`, level }));
const old = existsSync(output) ? JSON.parse(readFileSync(output)) : [];
const all = [...old.filter((c) => (c.level ?? 'A2') !== level), ...added]
  .sort((a, b) => (a.level ?? 'A2').localeCompare(b.level ?? 'A2'));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(all, null, 1));
console.log(`${added.length} ${level} conversations, ${all.length} in ${output}`);
