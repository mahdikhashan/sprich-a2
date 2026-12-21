// Plays every dialogue with every role and checks that all lines of the book
// appear once, in order. Usage: node tools/check-order.mjs [data.json]
import { readFileSync } from 'node:fs';
import { openingLines, afterOwnLine } from '../script.js';

const data = JSON.parse(readFileSync(process.argv[2] ?? 'data/conversations.json'));
let runs = 0;
const failed = [];
for (const conversation of data) {
  const { turns } = conversation;
  for (const role of new Set(turns.map((t) => t.s))) {
    runs++;
    const shown = [...openingLines(turns, role)];
    const own = turns.filter((t) => t.s === role);
    own.forEach((line, n) => shown.push(line, ...afterOwnLine(turns, role, n).lines));
    if (shown.length !== turns.length || shown.some((t, i) => t !== turns[i])) {
      failed.push(`${conversation.level ?? 'A2'} L${conversation.lesson} ${conversation.title} as ${role}`);
    }
  }
}
const lessons = new Set(data.map((c) => `${c.level ?? 'A2'}-${c.lesson}`)).size;
console.log(`${lessons} lessons, ${data.length} dialogues, ${runs} role choices, ${failed.length} failed`);
if (failed.length) console.log(failed.join('\n'));
process.exitCode = failed.length ? 1 : 0;
