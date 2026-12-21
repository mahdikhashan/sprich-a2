// A card at the start that offers to install the app.
// Chrome and Edge can do it with one click. Safari, and Firefox on Android, only
// let the person do it from their menu, so they get the steps.

const card = document.getElementById('install');
const text = document.getElementById('install-text');
const yes = document.getElementById('install-yes');
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const agent = navigator.userAgent;
const ios = /iPhone|iPad|iPod/.test(agent) || (agent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const macSafari = !ios && agent.includes('Macintosh') && /Version\/.+Safari/.test(agent);
const androidFirefox = agent.includes('Android') && agent.includes('Firefox');
const wanted = !installed && localStorage.getItem('install') !== 'later';

const offer = (message) => {
  text.textContent = message;
  card.hidden = false;
};

let prompt = null; // the browser's own install dialog, where there is one
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  prompt = event;
  if (!wanted) return;
  yes.hidden = false;
  offer('Installiere die App. Dann startest du sie direkt, wie ein normales Programm.');
});
addEventListener('appinstalled', () => (card.hidden = true));

yes.onclick = async () => {
  card.hidden = true;
  await prompt?.prompt();
  prompt = null;
};
document.getElementById('install-later').onclick = () => {
  localStorage.setItem('install', 'later');
  card.hidden = true;
};

if (wanted && ios) offer('So installierst du die App: Tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“.');
if (wanted && macSafari) offer('So installierst du die App: Klicke oben auf „Ablage“ und dann auf „Zum Dock hinzufügen“.');
if (wanted && androidFirefox) offer('So installierst du die App: Tippe auf das Menü (⋮) und dann auf „Installieren“ oder „Zum Startbildschirm hinzufügen“.');
