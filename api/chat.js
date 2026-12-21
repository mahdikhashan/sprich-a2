// Vercel function: one conversation turn on Cloudflare Workers AI.
// It exists because Cloudflare's API cannot be called from a web page.
// Needs APP_PASSWORD, CF_ACCOUNT_ID and CF_API_TOKEN in the Vercel project.

const SPEECH_MODEL = '@cf/openai/whisper-large-v3-turbo';
const CHAT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

// Published rates, in neurons.
const PER_AUDIO_MINUTE = 46.63;
const PER_INPUT_TOKEN = 26668 / 1e6;
const PER_OUTPUT_TOKEN = 204805 / 1e6;

const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function run(model, input) {
  const { CF_ACCOUNT_ID, CF_API_TOKEN } = process.env;
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    const error = new Error(data.errors?.[0]?.message ?? `Cloudflare ${response.status}`);
    error.status = response.status === 429 ? 429 : 502;
    throw error;
  }
  return data.result;
}

export async function POST(request) {
  const { APP_PASSWORD, CF_ACCOUNT_ID, CF_API_TOKEN } = process.env;
  // Without the password anyone on the internet could spend your free allowance.
  if (!APP_PASSWORD || request.headers.get('x-app-password') !== encodeURIComponent(APP_PASSWORD)) {
    return reply(401, { error: 'Unauthorized' });
  }
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) return reply(501, { error: 'Cloudflare is not configured' });

  const { system, messages, audio, speaker, schema } = await request.json().catch(() => ({}));
  if (typeof system !== 'string' || !Array.isArray(messages) || typeof audio !== 'string') {
    return reply(400, { error: 'Bad request' });
  }

  // 16 kHz, 16-bit mono: 32,000 bytes per second.
  let neurons = ((audio.length * 3) / 4 / 32000 / 60) * PER_AUDIO_MINUTE;

  try {
    const heard = (await run(SPEECH_MODEL, { audio, language: 'de' })).text?.trim() ?? '';
    if (!heard) return reply(200, { heard, speaker, reply: 'Wie bitte? Noch einmal, bitte.', correction: '', neurons });

    const result = await run(CHAT_MODEL, {
      messages: [{ role: 'system', content: system }, ...messages, { role: 'user', content: heard }],
      max_tokens: 400,
      response_format: { type: 'json_schema', json_schema: schema },
    });
    // Documented both as a string and as an object, so accept either.
    const answer = typeof result.response === 'string' ? JSON.parse(result.response) : result.response;
    neurons += (result.usage?.prompt_tokens ?? 0) * PER_INPUT_TOKEN + (result.usage?.completion_tokens ?? 0) * PER_OUTPUT_TOKEN;
    return reply(200, { ...answer, heard, neurons });
  } catch (error) {
    return reply(error.status ?? 502, { error: error.message });
  }
}
