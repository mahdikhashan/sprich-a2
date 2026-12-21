// Optional: extract conversations on a computer instead of in the app.
// Usage: npm i pdfjs-dist@4 && node tools/extract.mjs <transcripts.pdf> [data/conversations.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as pdfjs from '../vendor/pdf.min.mjs';
import { parsePdf } from '../parser.js';

const [input, output = 'data/conversations.json'] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node tools/extract.mjs <transcripts.pdf> [output.json]');
  process.exit(1);
}
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
const conversations = await parsePdf(pdfjs, new Uint8Array(readFileSync(input)));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(conversations, null, 1));
console.log(`${conversations.length} conversations -> ${output}`);
