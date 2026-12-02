import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = fs.readFileSync(path.join(root, 'src/modules/06-theme.js'), 'utf8');
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) console.log('PASS', name);
  else { failed++; console.error('FAIL', name, detail); }
}

const store = new Map();
const localStorage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: key => { store.delete(key); },
};
const rootElement = { dataset: {}, style: {} };
const document = {
  documentElement: rootElement,
  querySelector: () => null,
  addEventListener: () => {},
  createElement: () => ({ className: '', append() {}, setAttribute() {} }),
};
let prefersDark = false;
const window = { addEventListener: () => {}, matchMedia: () => ({ matches: prefersDark, addEventListener: () => {}, addListener: () => {} }) };

const context = vm.createContext({
  window,
  document,
  localStorage,
  I18N: { en: {}, ja: {}, ko: {} },
  Intl,
  Date,
  Math,
  Number,
  String,
  console,
  setInterval: () => 1,
  clearInterval: () => {},
  t: value => value,
  refreshSettingsModal: () => {},
});
vm.runInContext(source, context, { filename: '06-theme.js' });

check('defaults to automatic', context.themeMode() === 'auto');
check('theme applied on load', rootElement.dataset.theme === 'light' || rootElement.dataset.theme === 'dark');

// Shanghai, summer solstice: sunrise around 04:50 and sunset around 19:00 CST,
// i.e. 20:50 and 11:00 UTC. Allow a generous half-hour approximation window.
const shanghai = context.solarEvents(new Date(Date.UTC(2026, 5, 21, 4, 0, 0)), 31.23, 121.47);
const sunriseUtc = shanghai.sunrise.getUTCHours() * 60 + shanghai.sunrise.getUTCMinutes();
const sunsetUtc = shanghai.sunset.getUTCHours() * 60 + shanghai.sunset.getUTCMinutes();
check('summer sunrise is before local 06:00', sunriseUtc > 19 * 60 && sunriseUtc < 21 * 60, String(sunriseUtc));
check('summer sunset is after local 18:00', sunsetUtc > 10 * 60 && sunsetUtc < 12 * 60, String(sunsetUtc));
check('summer day is longer than twelve hours', (sunsetUtc - sunriseUtc + 1440) % 1440 > 12 * 60);

const polarNight = context.solarEvents(new Date(Date.UTC(2026, 11, 21, 12)), 80, 20);
check('polar night is detected', !!polarNight.polarNight, JSON.stringify(polarNight));
const polarDay = context.solarEvents(new Date(Date.UTC(2026, 5, 21, 12)), 80, 20);
check('polar day is detected', !!polarDay.polarDay, JSON.stringify(polarDay));

const next = context.themeNextChange(new Date(Date.UTC(2026, 5, 21, 4, 0, 0)));
check('next change is a future timestamp', next > Date.UTC(2026, 5, 21, 4, 0, 0), String(next));

store.set('offlineLibraryTheme', 'dark');
check('manual dark mode wins', context.resolvedTheme(new Date(Date.UTC(2026, 5, 21, 4))) === 'dark');
context.applyTheme();
check('manual mode is not stored as automatic state', !store.has('offlineLibraryThemeResolved'));

store.set('offlineLibraryTheme', 'auto');
context.applyTheme();
check('auto mode follows a light system setting', context.resolvedTheme(new Date(Date.UTC(2026, 5, 21, 4))) === 'light');
prefersDark = true;
check('auto mode follows a dark system setting', context.resolvedTheme(new Date(Date.UTC(2026, 5, 21, 4))) === 'dark');
context.applyTheme();
check('auto mode does not store solar state', !store.has('offlineLibraryThemeResolved') && rootElement.dataset.theme === 'dark');
prefersDark = false;

store.set('offlineLibraryTheme', 'solar');
context.applyTheme();
check('solar mode resolves from sunrise and sunset', rootElement.dataset.theme === 'light' || rootElement.dataset.theme === 'dark');
check('solar mode stores the resolved theme', store.get('offlineLibraryThemeResolved') === rootElement.dataset.theme);
check('solar mode stores the next change', Number(store.get('offlineLibraryThemeUntil')) > Date.now() || Number(store.get('offlineLibraryThemeUntil')) === 0);

if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(1); }
console.log('\nAll theme checks passed.');
