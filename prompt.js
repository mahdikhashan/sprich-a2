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

export function systemPrompt(conversation, userRole) {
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
- Sprich einfaches Deutsch auf ${levelOf(conversation)}-Niveau: 1 bis 3 kurze Sätze, Wortschatz und Grammatik wie im Dialog.
- Wenn der Originaldialog zu Ende ist, führe das Gespräch noch 3 bis 5 Wechsel im selben Thema weiter und verabschiede dich dann.
- Sprich nie den Text für "${userRole}".

Antworte als JSON:
- "heard": was der Lerner gesagt hat (bei Audio eine genaue Abschrift, Fehler nicht korrigieren).
- "speaker": welche deiner Rollen jetzt spricht.
- "reply": was diese Rolle sagt, ohne Namen davor.
- "correction": wenn der Lerner einen wichtigen Fehler gemacht hat, die bessere Form als ein kurzer Satz, sonst "".
Wenn in der Aufnahme nichts zu verstehen ist, lass "heard" leer und bitte in deiner Rolle um Wiederholung.`;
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
