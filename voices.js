// Who sounds how: the speaker's gender from their label, and a Gemini voice for it.

const FEMALE = new Set(`Fr Monica Karen Nicola Pamela Caroline Maria Emilia Carlotta Sara Christina Lisa Gabi Carla Olivia
Hannah Noemi Mia Anna Michaela Sophie Lena Eva Charlotte Vanessa Jemma Daniella Yana Bettina Paula Amanda Rebecca
Stefanie Maike Laura Steffie Nina Kerstin Christine Kim Lea Frau Mutter Oma Mädchen`.split(/\s+/));

const MALE = new Set(`Marc Leandro Feng Ben David Mann Jan Max Leon Vater Günther Mark Bernd Jakob Theo Jonas Luca Kai
Franz Frank Berti Junge Opa Nachbar Jean Daniel Peter Alexis Freund Fabian Alex Nils Omar Herr Vermieter Moderator
Verkäufer Kellner Mitarbeiter Bankangestellter Bankberater Kunde Patient Gast Dr Kind`.split(/\s+/));

const VOICES = { female: ['Sulafat', 'Despina', 'Aoede'], male: ['Achird', 'Algieba', 'Charon'] };

export function genderOf(speaker) {
  const first = speaker.split(/[\s,./]+/)[0]; // "Frau Rossi" -> Frau, "Kunde 2" -> Kunde
  if (FEMALE.has(first) || /(in|innen)$/.test(first) && !MALE.has(first)) return 'female';
  if (MALE.has(first)) return 'male';
  return null;
}

// Every speaker of a dialogue gets their own voice where possible.
export function castVoices(speakers) {
  const used = { female: 0, male: 0 };
  return new Map(speakers.map((speaker, i) => {
    const gender = genderOf(speaker) ?? (i % 2 ? 'male' : 'female');
    const list = VOICES[gender];
    return [speaker, { gender, name: list[used[gender]++ % list.length] }];
  }));
}
