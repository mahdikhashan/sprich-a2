// Today's usage, counted on this device. Neither provider reports what is left,
// so Cloudflare is estimated from its published rates and Gemini is counted.

export const CLOUDFLARE_DAILY = 10000; // free "neurons" per day

// Each provider starts its day at a different time.
const today = {
  cloudflare: () => new Date().toISOString().slice(0, 10), // midnight UTC
  gemini: () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), // midnight Pacific
};

export function usage(provider) {
  const saved = JSON.parse(localStorage.getItem(`usage-${provider}`) ?? 'null');
  return saved?.day === today[provider]() ? saved : { day: today[provider](), requests: 0, neurons: 0, models: {} };
}

export function countRequest(provider, { model, neurons = 0, limited = false } = {}) {
  const data = usage(provider);
  if (!limited) data.requests++;
  data.neurons += neurons;
  if (model) {
    const entry = (data.models[model] ??= { requests: 0, limited: false });
    if (!limited) entry.requests++;
    entry.limited = limited;
  } else {
    data.limited = limited;
  }
  localStorage.setItem(`usage-${provider}`, JSON.stringify(data));
}

export function cloudflareLeft() {
  const data = usage('cloudflare');
  return data.limited ? 0 : Math.max(0, Math.round(100 - (data.neurons / CLOUDFLARE_DAILY) * 100));
}
