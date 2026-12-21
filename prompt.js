// Everything the model is told about the role play lives here.

// Short theme labels per lesson (A2), written for this app.
export const THEMES = {
  1: 'Kennenlernen, Deutsch lernen', 2: 'Kleidung und Aussehen', 3: 'Familie und Freunde',
  4: 'Wohnen', 5: 'Essen und Einkaufen', 6: 'Stadt, Kunst und Gefühle',
  7: 'Schule und Beruf', 8: 'Körper und Gesundheit', 9: 'Medien und Feste',
  10: 'Einkaufen, Komplimente, Geschenke', 11: 'Geld und Werte', 12: 'Urlaub und Reisen',
};

export function systemPrompt(conversation, userRole) {
  const others = [...new Set(conversation.turns.map((t) => t.s))].filter((s) => s !== userRole);
  const script = conversation.turns.map((t) => `${t.s}: ${t.t}`).join('\n');
  return `Du bist Gesprächspartner in einem Rollenspiel für Deutschlernende auf Niveau A2.
Thema der Lektion: ${THEMES[conversation.lesson] ?? 'Alltag'}.
Der Lerner spielt "${userRole}". Du spielst: ${others.join(', ')}.

Originaldialog aus dem Kurs:
---
${script}
---

Regeln:
- Bleib in deiner Rolle und beim Thema des Originaldialogs. Folge seinem Ablauf, aber reagiere natürlich auf das, was der Lerner wirklich sagt, auch wenn es anders ist als im Original.
- Sprich einfaches Deutsch auf A2-Niveau: 1 bis 3 kurze Sätze, Wortschatz und Grammatik wie im Dialog.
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
  type: 'OBJECT',
  properties: {
    heard: { type: 'STRING' },
    speaker: { type: 'STRING' },
    reply: { type: 'STRING' },
    correction: { type: 'STRING' },
  },
  required: ['heard', 'speaker', 'reply', 'correction'],
};
