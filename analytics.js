// Vercel Web Analytics. The free plan counts page views only, so activity is
// recorded as page views with made-up paths, such as /a1/lektion-3/antwort.
// Never put dialogue text, role names or anything the learner said in a path.

const deployed = !['localhost', '127.0.0.1'].includes(location.hostname);

window.va ??= (...args) => (window.vaq ??= []).push(args);
if (deployed) {
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.defer = true;
  script.dataset.disableAutoTrack = '1'; // the address never changes in this app
  document.head.append(script);
}

export function track(path) {
  if (deployed) window.va('pageview', { route: path, path });
}
