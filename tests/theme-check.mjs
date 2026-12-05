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

// Automatic contrast guard: pure colour maths used by the theme module.
const black = { r: 0, g: 0, b: 0, a: 1 };
const white = { r: 255, g: 255, b: 255, a: 1 };
const darkBg = { r: 18, g: 22, b: 25, a: 1 };
check('black on white is the maximum 21:1 contrast', Math.abs(context.contrastRatio(black, white) - 21) < 0.01, String(context.contrastRatio(black, white)));
check('compositing a half-transparent black over white gives mid grey', (() => {
  const c = context.compositeColor({ r: 0, g: 0, b: 0, a: 0.5 }, white);
  return Math.abs(c.r - 127.5) < 0.6 && Math.abs(c.g - 127.5) < 0.6 && Math.abs(c.b - 127.5) < 0.6;
})(), JSON.stringify(context.compositeColor({ r: 0, g: 0, b: 0, a: 0.5 }, white)));
check('already readable text is left untouched', context.contrastReadableColor(white, black, 4.5) === null);
const fixedDark = context.contrastReadableColor({ r: 44, g: 51, b: 54, a: 1 }, darkBg, 4.5);
check('dark ink on a dark background is lifted to pass WCAG', fixedDark && context.contrastRatio(fixedDark, darkBg) >= 4.49, JSON.stringify(fixedDark));
const fixedBlue = context.contrastReadableColor({ r: 47, g: 111, b: 159, a: 1 }, darkBg, 4.5);
check('a failing accent keeps its hue while it lightens', fixedBlue && fixedBlue.b > fixedBlue.r && context.contrastRatio(fixedBlue, darkBg) >= 4.49, JSON.stringify(fixedBlue));
const fixedLight = context.contrastReadableColor({ r: 250, g: 250, b: 250, a: 1 }, { r: 250, g: 250, b: 250, a: 1 }, 4.5);
check('light ink on a light background is darkened', fixedLight && context.contrastRatio(fixedLight, { r: 250, g: 250, b: 250, a: 1 }) >= 4.49, JSON.stringify(fixedLight));

if (failed) { console.error(`\n${failed} check(s) failed.`); process.exit(1); }
console.log('\nAll theme checks passed.');
