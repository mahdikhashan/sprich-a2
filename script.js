// Which lines of the book's dialogue the app speaks, and when. The learner
// speaks the lines of their role; every other line is played exactly as written.

// Index of the learner's line number n (0, 1, 2 …), or -1 if there is none.
function ownLine(turns, role, n) {
  let seen = 0;
  return turns.findIndex((t) => t.s === role && seen++ === n);
}

// The lines before the learner speaks for the first time.
export function openingLines(turns, role) {
  const first = ownLine(turns, role, 0);
  return first === -1 ? turns : turns.slice(0, first);
}

// After the learner's line number n: the other lines up to their next one.
// "free" means the book is over and the AI carries the conversation on.
export function afterOwnLine(turns, role, n) {
  const at = ownLine(turns, role, n);
  if (at === -1 || at === turns.length - 1) return { lines: [], free: true };
  const next = ownLine(turns, role, n + 1);
  return { lines: turns.slice(at + 1, next === -1 ? turns.length : next), free: false };
}
