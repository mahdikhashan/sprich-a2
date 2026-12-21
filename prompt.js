// Everything the model is told about the role play lives here.

// Per lesson: title as in the course's table of contents, an icon, the grammar focus.
const A2 = {
  1: { title: 'Deutsch global', icon: 'globe', grammar: 'Perfekt mit trennbaren Verben, Dativpronomen, weil, seit' },
  2: { title: 'Gut aussehen', icon: 'shirt', grammar: 'dieser/welcher, Komparativ und Superlativ' },
  3: { title: 'Familie und Freunde', icon: 'users', grammar: 'Präteritum, sollte, reziproke Verben' },
  4: { title: 'Die Ferienwohnung', icon: 'house', grammar: 'Wechselpräpositionen, legen/liegen, stellen/stehen' },
  5: { title: 'Guten Appetit', icon: 'utensils', grammar: 'hätte/könnte, einer/welche' },
  6: { title: 'Trends & mehr', icon: 'palette', grammar: 'reflexive Verben, Verben mit Präposition, während' },
  7: { title: 'Schule und Beruf', icon: 'graduation-cap', grammar: 'Modalverben im Präteritum, deshalb, wenn, dass' },
  8: { title: 'Glück und Gesundheit', icon: 'clover', grammar: 'wäre, von … bis, genauso … wie, als' },
  9: { title: 'Freie Zeit', icon: 'tv', grammar: 'dann, Verben mit Dativ und Akkusativ' },
  10: { title: 'So macht es Spaß!', icon: 'gift', grammar: 'lassen, Genitiv, Adjektivendungen' },
  11: { title: 'Welt im Wandel', icon: 'banknote', grammar: 'Passiv Präsens, indirekte Fragen' },
  12: { title: 'Ab in den Urlaub', icon: 'luggage', grammar: 'Präpositionaladverbien, Wegbeschreibung' },
};

// A1: short topic labels written for this app.
const A1 = {
  1: { title: 'Hallo und Tschüss', icon: 'globe', grammar: 'sein, heißen, W-Fragen' },
  2: { title: 'Wie geht’s? Familie', icon: 'users', grammar: 'mein/dein, du und Sie, Zahlen' },
  3: { title: 'Essen und Einkaufen', icon: 'utensils', grammar: 'Akkusativ, Verben im Präsens' },
  4: { title: 'Menschen und Dinge', icon: 'message-circle', grammar: 'der/die/das, kein, Uhrzeit' },
  5: { title: 'Freizeit', icon: 'tv', grammar: 'trennbare Verben, Uhrzeit' },
  6: { title: 'Wohnen', icon: 'house', grammar: 'Possessivartikel, Adjektive' },
  7: { title: 'Wetter und Leben', icon: 'graduation-cap', grammar: 'Datum, war/hatte, Perfekt' },
  8: { title: 'Unterwegs', icon: 'luggage', grammar: 'mit + Dativ, Modalverben' },
  9: { title: 'Verabreden und essen', icon: 'gift', grammar: 'mögen, möchten, wollen' },
  10: { title: 'Pläne und Reisen', icon: 'palette', grammar: 'würde gern, Monate und Jahreszeiten' },
  11: { title: 'Sport und Gesundheit', icon: 'clover', grammar: 'gefallen, Dativ, Imperativ' },
  12: { title: 'Beim Arzt', icon: 'scroll-text', grammar: 'sollen, müssen, Imperativ' },
};

export const LESSONS = { A1, A2 };
export const levelOf = (conversation) => conversation.level ?? 'A2';

// How the characters may speak at each level. This holds even when the learner
// says something that is not in the book, or speaks better than the level.
const LEVEL_RULES = {
  A1: `SPRACHNIVEAU A1 (Anfänger) - das ist die wichtigste Regel:
- Höchstens 2 sehr kurze Sätze, jeder höchstens 8 Wörter.
- Nur sehr häufige Alltagswörter, die ein Anfänger kennt.
- Nur Hauptsätze im Präsens. Von Vergangenheit nur "war", "hatte" und einfaches Perfekt, und nur wenn die Lektion das schon kennt.
- Keine Nebensätze (kein weil, dass, wenn, obwohl), kein Konjunktiv (nur "möchte"), kein Passiv, kein Genitiv, keine Redewendungen.
- Beispiel gut: "Ich komme aus Berlin. Und du?" Beispiel zu schwer: "Ich bin eigentlich in Berlin aufgewachsen, und du?"`,
  A2: `SPRACHNIVEAU A2 (Grundkenntnisse) - das ist die wichtigste Regel:
- Höchstens 3 kurze Sätze, jeder höchstens 12 Wörter.
- Häufige Alltagswörter zum Thema.
- Präsens, Perfekt, Modalverben, einfache Nebensätze mit weil, dass, wenn. Höflichkeit mit "hätte", "könnte", "würde".
- Keine langen Schachtelsätze, kein Plusquamperfekt, kein Konjunktiv I, keine seltenen Wörter und keine schwierigen Redewendungen (das ist B1 oder höher).
- Beispiel gut: "Ich war gestern im Kino, weil ich frei hatte." Beispiel zu schwer: "Nachdem ich Feierabend hatte, habe ich mich spontan fürs Kino entschieden."`,
};

// Grammar the course has introduced up to and including this lesson.
function grammarSoFar(level, lesson) {
  return Object.entries(LESSONS[level] ?? {})
    .filter(([number]) => Number(number) <= lesson)
    .map(([, about]) => about.grammar)
    .join('; ');
}

export function systemPrompt(conversation, userRole) {
  const level = levelOf(conversation);
  const others = [...new Set(conversation.turns.map((t) => t.s))].filter((s) => s !== userRole);
  const script = conversation.turns.map((t) => `${t.s}: ${t.t}`).join('\n');
  return `Du bist Gesprächspartner in einem Rollenspiel für Deutschlernende auf Niveau ${levelOf(conversation)}.
Thema der Lektion: ${LESSONS[levelOf(conversation)][conversation.lesson]?.title ?? 'Alltag'}.
Grammatik der Lektion (ab und zu natürlich benutzen): ${LESSONS[levelOf(conversation)][conversation.lesson]?.grammar ?? levelOf(conversation)}.
Der Lerner spielt "${userRole}". Du spielst: ${others.join(', ')}.

Originaldialog aus dem Kurs:
---
${script}
---

Regeln:
- Bleib in deiner Rolle und beim Thema des Originaldialogs. Folge seinem Ablauf, aber reagiere natürlich auf das, was der Lerner wirklich sagt, auch wenn es anders ist als im Original.
- Wortschatz und Grammatik wie im Originaldialog und in den Lektionen bis jetzt: ${grammarSoFar(level, conversation.lesson) || level}.
- Wenn der Lerner etwas anderes sagt als im Original, antworte natürlich darauf, aber genauso einfach. Werde nie schwieriger, auch nicht, wenn der Lerner sehr gut spricht oder nach etwas Kompliziertem fragt.
- "correction" benutzt nur Deutsch auf Niveau ${level}.
- Wenn der Lerner gerade seine letzte Zeile aus dem Originaldialog gesagt hat, antworte mit einem kurzen Abschluss oder Abschied. Stelle dann keine Frage mehr, denn das Gespräch ist zu Ende.
- Sprich nie den Text für "${userRole}".

Antworte als JSON:
- "heard": was der Lerner gesagt hat (bei Audio eine genaue Abschrift, Fehler nicht korrigieren).
- "speaker": welche deiner Rollen jetzt spricht.
- "reply": was diese Rolle sagt, ohne Namen davor. Prüfe vor dem Antworten: Ist jeder Satz wirklich ${level}? Wenn nicht, mach ihn einfacher.
- "correction": wenn der Lerner einen wichtigen Fehler gemacht hat, die bessere Form als ein kurzer Satz, sonst "".
Wenn in der Aufnahme nichts zu verstehen ist, lass "heard" leer und bitte in deiner Rolle um Wiederholung.

${LEVEL_RULES[level] ?? LEVEL_RULES.A2}`;
}

export const SCHEMA = {
  type: 'object',
  properties: {
    heard: { type: 'string' },
    speaker: { type: 'string' },
    reply: { type: 'string' },
    correction: { type: 'string' },
  },
  required: ['heard', 'speaker', 'reply', 'correction'],
};
