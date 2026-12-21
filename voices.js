// Who sounds how: male or female, from the speaker's label.

const FEMALE = new Set(`Fr Amanda Martha Emma Sofie Klara Julia Evelyn Aylin Stephanie Avia Natascha Linda Hilde Tina Morgan Monica Karen Nicola Pamela Caroline Maria Emilia Carlotta Sara Christina Lisa Gabi Carla Olivia
Hannah Noemi Mia Anna Michaela Sophie Lena Eva Charlotte Vanessa Jemma Daniella Yana Bettina Paula Amanda Rebecca
Stefanie Maike Laura Steffie Nina Kerstin Christine Kim Lea Frau Mutter Oma Mädchen`.split(/\s+/));

const MALE = new Set(`Mario Fabio Paul Tom Mike Lorenz Steff Manu Pierro Lee Johannes Tim Chris Jörg Jens Elias Interviewer Sprecher Marc Leandro Feng Ben David Mann Jan Max Leon Vater Günther Mark Bernd Jakob Theo Jonas Luca Kai
Franz Frank Berti Junge Opa Nachbar Jean Daniel Peter Alexis Freund Fabian Alex Nils Omar Herr Vermieter Moderator
Verkäufer Kellner Mitarbeiter Bankangestellter Bankberater Kunde Patient Gast Dr Kind`.split(/\s+/));

export function genderOf(speaker) {
  if (speaker.endsWith(' Frau')) return 'female';
  const first = speaker.split(/[\s,./]+/)[0]; // "Frau Rossi" -> Frau, "Kunde 2" -> Kunde
  if (FEMALE.has(first) || /(in|innen)$/.test(first) && !MALE.has(first)) return 'female';
  if (MALE.has(first)) return 'male';
  return null;
}

// Neutral labels ("A", "Alle") alternate between the two voices.
export function castVoices(speakers) {
  return new Map(speakers.map((speaker, i) => [speaker, { gender: genderOf(speaker) ?? (i % 2 ? 'male' : 'female') }]));
}
