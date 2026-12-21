# Sprich A2

A small PWA for practising German A2 dialogues by voice. Pick a conversation, pick your role, and Gemini plays everyone else, staying close to the original script and then carrying it on for a few turns.

Proof of concept: plain HTML and JavaScript, no build step, no server.

## Use it

1. Open the deployed site on your phone and add it to the home screen (iOS: Share → *Add to Home Screen*; Android: menu → *Install app*).
2. Tap ⚙ and paste a free Gemini API key from <https://aistudio.google.com/apikey>.
3. Tap **Transkript importieren** and choose your transcript PDF (or a JSON file).
4. Choose a dialogue and a role, then tap the microphone to start and again to send.

**Text verbergen** blurs the messages for listening practice; tap a bubble to peek. **Tipp** shows your original line.

## Deploy on Vercel

Import this repository at <https://vercel.com/new>, framework preset **Other**, no build command. That is all: there are no environment variables.

## Your data

- **No course material is in this repository.** The transcripts are copyrighted by their publisher. You import your own copy, and it stays in your browser's storage. The bundled dialogues are original examples.
- The API key is stored in your browser only and sent only to Google.
- Your recordings and the selected dialogue go to Google's Gemini API. On the free tier Google may use them to improve its products.

## Run locally

```bash
python3 -m http.server 8000
```

The microphone needs `localhost` or HTTPS.

## Import format

The PDF importer expects the two-column "Transkriptionen" layout. To extract on a computer instead: `node tools/extract.mjs file.pdf` writes `data/conversations.json` (ignored by git). The JSON is a list of:

```json
{ "lesson": 1, "title": "Dialog 1", "turns": [{ "s": "Speaker", "t": "Text" }] }
```

## Change the behaviour

The role-play instructions are in [`prompt.js`](prompt.js).

## Third party

`vendor/` holds [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0, licence included).
