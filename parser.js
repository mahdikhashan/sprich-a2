// Turns a two-column "Transkriptionen" PDF into a list of conversations.
// Used by the app (in the browser) and by tools/extract.mjs (Node).

const COLUMNS = [57, 312]; // left edge of speaker names, per column
const SPLIT = 295;
const SUBHEAD = /^(Dialog \d+|Teil \d+|Skript [A-Z]|[A-C]|\d)$/;
const NAME_START = /^(Herr|Sara, Max,|Mutter\s?\/|Dr\. Brink-)$/; // names wrapped onto two lines

async function readPage(page) {
  const { items } = await page.getTextContent();
  return items
    .filter((i) => i.str.trim())
    .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], size: Math.abs(i.transform[3]) }))
    .filter((i) => i.y > 45 && i.y < 765); // drop page header and footer
}

function toLines(items, column) {
  const inColumn = items.filter((i) => (column === 0 ? i.x < SPLIT : i.x >= SPLIT));
  inColumn.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of inColumn) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) < 3) last.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines;
}

const join = (items) => items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();

function append(a, b) {
  if (!a) return b;
  if (/\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) && !/^(und|oder)\b/.test(b)) return a.slice(0, -1) + b;
  return `${a} ${b}`;
}

export async function parsePdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const blocks = [];
  let lesson = 0, exercise = '', part = '', block = null, turn = null, pending = '';

  const open = () => {
    block = { lesson, exercise, part, turns: [] };
    blocks.push(block);
    turn = null;
    pending = '';
  };

  for (let n = 1; n <= doc.numPages; n++) {
    const items = await readPage(await doc.getPage(n));
    for (let column = 0; column < 2; column++) {
      const base = COLUMNS[column];
      for (const line of toLines(items, column)) {
        const [first] = line.items;
        const whole = join(line.items);
        const lessonMatch = whole.match(/^Lektion (\d+)$/);
        if (lessonMatch && first.size > 12) { lesson = +lessonMatch[1]; block = null; continue; }
        if (first.size > 10.5) {
          const title = whole.replace(/^[A-D] (?=Aufgabe)/, '');
          if (/Aufgabe/.test(title)) { exercise = title; part = ''; open(); }
          continue;
        }
        if (!block) continue;
        if (first.x < base + 3 && SUBHEAD.test(whole)) {
          part = /^\d$/.test(whole) ? `Teil ${whole}` : whole;
          open();
          continue;
        }
        let rest = line.items;
        if (first.x < base + 3) {
          const label = first.str.trim();
          if (NAME_START.test(label)) {
            pending = label;
            rest = line.items.slice(1);
          } else if (label.endsWith(':')) {
            let speaker = label.slice(0, -1).trim();
            if (pending) speaker = pending.endsWith('-') ? pending.slice(0, -1) + speaker : `${pending} ${speaker}`;
            if (speaker === 'Dr. Brinkmann') speaker = 'Dr. B.';
            pending = '';
            turn = { s: speaker, t: '' };
            block.turns.push(turn);
            rest = line.items.slice(1);
          } else if (label !== '…') {
            turn = null; // word lists and reading texts have no speaker
            continue;
          } else continue;
        }
        if (turn && rest.length) turn.t = append(turn.t, join(rest));
      }
    }
  }
  return clean(blocks);
}

function clean(blocks) {
  const seen = new Set();
  const result = [];
  for (const b of blocks) {
    const turns = b.turns.filter((t) => t.t && !t.t.startsWith('(('));
    if (turns.length < 2 || new Set(turns.map((t) => t.s)).size < 2) continue;
    const key = JSON.stringify(turns);
    if (seen.has(key)) continue;
    seen.add(key);
    const title = [b.exercise, b.part].filter(Boolean).join(' · ');
    result.push({ id: `l${b.lesson}-${result.length + 1}`, lesson: b.lesson, title, turns });
  }
  return result;
}
