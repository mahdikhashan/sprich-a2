// Today's usage, counted on this device. Cloudflare does not report what is
// left, so it is estimated from the published rates.

export const CLOUDFLARE_DAILY = 10000; // free "neurons" per day
const today = () => new Date().toISOString().slice(0, 10); // resets at midnight UTC

export function usage() {
  const saved = JSON.parse(localStorage.getItem('usage-cloudflare') ?? 'null');
  return saved?.day === today() ? saved : { day: today(), requests: 0, neurons: 0, limited: false };
}

export function countRequest({ neurons = 0, limited = false } = {}) {
  const data = usage();
  if (!limited) data.requests++;
  data.neurons += neurons;
  data.limited = limited;
  localStorage.setItem('usage-cloudflare', JSON.stringify(data));
}

export function cloudflareLeft() {
  const data = usage();
  return data.limited ? 0 : Math.max(0, Math.round(100 - (data.neurons / CLOUDFLARE_DAILY) * 100));
}
