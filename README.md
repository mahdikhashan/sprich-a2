# Sprich Deutsch

A small PWA for practising German A1 and A2 dialogues by voice. Pick a conversation and your role. The app speaks every other line of the book's dialogue in order, while Cloudflare Workers AI understands and corrects what you say; when the dialogue is over, the AI carries it on for a few turns.

Proof of concept: plain HTML and JavaScript and one small Vercel function, no build step.

## Use it

1. Open the deployed site on your phone and enter the app password.
2. On the first visit, pick the voice.
3. Add it to the home screen (iOS: Share → *Add to Home Screen*; Android: menu → *Install app*).
4. Open a lesson, choose a dialogue and a role, then hold the microphone while you speak and let go to send.

Characters speak with German [Piper](https://github.com/rhasspy/piper) voices that run on your phone: Thorsten (male) and Kerstin (female), chosen per character in `voices.js`. Tap **Schöne Stimmen laden** once (about 160 MB). Until then the phone's own German voice speaks.

Each recording appears in the chat with the text that was understood. If the dialogue starts with another character, the app speaks first.

The next line of the original dialogue for each side appears in the chat in gray, with the first one popped up.

While another character is speaking, the microphone shows a sound wave and does not record.

The scroll button at the top of the chat switches between the next line for each side and the whole rest of the dialogue, both in gray. **Tipp** shows your original line.

Tap the heart on a dialogue, or at the top of its chat, to keep it under **Meine Favoriten** on the home page, under the A1/A2 tabs.

## Deploy on Vercel

The course dialogues live in `data/conversations.json`, which is not in git. Create it from your own transcript PDF (needs PDF.js in `vendor/`):

```bash
node tools/extract.mjs transcripts-a1.pdf A1
node tools/extract.mjs transcripts-a2.pdf A2
```

Then deploy from this folder with the Vercel CLI, so the file is uploaded with the app:

```bash
npx vercel link
```

```bash
npx vercel env add APP_PASSWORD production
```

```bash
npx vercel --prod
```

Do not use Vercel's Git import: it would deploy without the dialogues, and only the examples would show. Without `APP_PASSWORD` the dialogues are never served.

### Cloudflare Workers AI

The AI runs here. Create a token in the Cloudflare dashboard under Workers AI → *Use REST API*, copy your account ID there too, add both to Vercel, then deploy again:

```bash
npx vercel env add CF_ACCOUNT_ID production
```

```bash
npx vercel env add CF_API_TOKEN production
```

Speech recognition and replies then need no key in the app.

## Usage display

⚙ shows roughly how much of Cloudflare's free daily allowance is left, counted on this device only and estimated from the published rates.

## Statistics

The deployed app uses Vercel Web Analytics (enable it for your project). It counts page views; screens and actions are recorded as paths such as `/a1/lektion-3/antwort` (see `analytics.js`). No dialogue text or recordings are sent to it.

## Your data

- **No course material is in this repository.** The transcripts are copyrighted by their publisher. They are for your own practice, so keep the password to yourself.
- The password is stored in your browser.
- Your recordings and the selected dialogue go to Cloudflare.

## Run locally

```bash
python3 -m http.server 8000
```

The microphone needs `localhost` or HTTPS.

## Data format

A list of:

```json
{ "level": "A2", "lesson": 1, "title": "Dialog 1", "turns": [{ "s": "Speaker", "t": "Text" }] }
```

## Change the behaviour

The role-play instructions are in [`prompt.js`](prompt.js), with separate language rules for A1 and A2 (`LEVEL_RULES`).

## Third party

Icons are from [Lucide](https://lucide.dev) (ISC, licence in `vendor/`). `vendor/` also holds [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0, licence included).
