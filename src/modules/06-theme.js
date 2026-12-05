// Automatic light/dark theme.
//
// The default follows the system light/dark setting. A separate sunrise/sunset
// mode needs an approximate latitude and longitude; the system time zone only
// gives an offset, so common zones are mapped to their largest city and unknown
// zones fall back to the longitude implied by the offset and a mid-latitude.
// Every part runs locally: no network request and no geolocation permission.
const THEME_KEY = 'offlineLibraryTheme';
const THEME_RESOLVED_KEY = 'offlineLibraryThemeResolved';
const THEME_UNTIL_KEY = 'offlineLibraryThemeUntil';
const THEME_MODES = ['auto', 'solar', 'light', 'dark'];
const TZ_COORDS = {
  'Asia/Shanghai': [31.23, 121.47],
  'Asia/Chongqing': [29.56, 106.55],
  'Asia/Urumqi': [43.83, 87.62],
  'Asia/Hong_Kong': [22.32, 114.17],
  'Asia/Macau': [22.20, 113.54],
  'Asia/Taipei': [25.03, 121.57],
  'Asia/Tokyo': [35.68, 139.69],
  'Asia/Seoul': [37.57, 126.98],
  'Asia/Singapore': [1.35, 103.82],
  'Asia/Kuala_Lumpur': [3.14, 101.69],
  'Asia/Bangkok': [13.75, 100.50],
  'Asia/Jakarta': [-6.21, 106.85],
  'Asia/Manila': [14.60, 120.98],
  'Asia/Ho_Chi_Minh': [10.82, 106.63],
  'Asia/Kolkata': [22.57, 88.36],
  'Asia/Calcutta': [22.57, 88.36],
  'Asia/Dhaka': [23.81, 90.41],
  'Asia/Karachi': [24.86, 67.01],
  'Asia/Dubai': [25.20, 55.27],
  'Asia/Riyadh': [24.71, 46.68],
  'Asia/Tehran': [35.69, 51.39],
  'Asia/Jerusalem': [31.77, 35.21],
  'Europe/London': [51.50, -0.12],
  'Europe/Dublin': [53.35, -6.26],
  'Europe/Paris': [48.85, 2.35],
  'Europe/Berlin': [52.52, 13.40],
  'Europe/Madrid': [40.42, -3.70],
  'Europe/Rome': [41.90, 12.50],
  'Europe/Amsterdam': [52.37, 4.90],
  'Europe/Brussels': [50.85, 4.35],
  'Europe/Vienna': [48.21, 16.37],
  'Europe/Zurich': [47.37, 8.54],
  'Europe/Stockholm': [59.33, 18.07],
  'Europe/Oslo': [59.91, 10.75],
  'Europe/Copenhagen': [55.68, 12.57],
  'Europe/Helsinki': [60.17, 24.94],
  'Europe/Warsaw': [52.23, 21.01],
  'Europe/Kyiv': [50.45, 30.52],
  'Europe/Kiev': [50.45, 30.52],
  'Europe/Moscow': [55.75, 37.62],
  'Europe/Istanbul': [41.01, 28.98],
  'Europe/Lisbon': [38.72, -9.14],
  'Europe/Athens': [37.98, 23.73],
  'Africa/Lagos': [6.52, 3.38],
  'Africa/Accra': [5.60, -0.19],
  'Africa/Nairobi': [-1.29, 36.82],
  'Africa/Johannesburg': [-26.20, 28.05],
  'Africa/Cairo': [30.04, 31.24],
  'Africa/Casablanca': [33.57, -7.59],
  'America/New_York': [40.71, -74.01],
  'America/Chicago': [41.88, -87.63],
  'America/Denver': [39.74, -104.99],
  'America/Phoenix': [33.45, -112.07],
  'America/Los_Angeles': [34.05, -118.24],
  'America/Vancouver': [49.28, -123.12],
  'America/Toronto': [43.65, -79.38],
  'America/Montreal': [45.50, -73.57],
  'America/Mexico_City': [19.43, -99.13],
  'America/Bogota': [4.71, -74.07],
  'America/Lima': [-12.05, -77.04],
  'America/Sao_Paulo': [-23.55, -46.63],
  'America/Argentina/Buenos_Aires': [-34.60, -58.38],
  'America/Santiago': [-33.45, -70.67],
  'Australia/Sydney': [-33.87, 151.21],
  'Australia/Melbourne': [-37.81, 144.96],
  'Australia/Brisbane': [-27.47, 153.03],
  'Australia/Perth': [-31.95, 115.86],
  'Australia/Adelaide': [-34.93, 138.60],
  'Pacific/Auckland': [-36.85, 174.76],
  'Pacific/Honolulu': [21.31, -157.86]
};

function themeMode() {
  try {
    const v = String(localStorage.getItem(THEME_KEY) || 'auto');
    return THEME_MODES.includes(v) ? v : 'auto';
  } catch (e) { return 'auto'; }
}
function setThemeMode(mode) {
  const next = THEME_MODES.includes(mode) ? mode : 'auto';
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  applyTheme();
  refreshSettingsModal();
  return next;
}
function systemTimeZone() {
  try { return String(Intl.DateTimeFormat().resolvedOptions().timeZone || ''); } catch (e) { return ''; }
}
function timeZoneOffsetHours(date) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: systemTimeZone() || undefined,
      timeZoneName: 'longOffset'
    }).formatToParts(date);
    const raw = (parts.find(p => p.type === 'timeZoneName') || {}).value || '';
    const m = raw.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/i);
    if (!m) return -date.getTimezoneOffset() / 60;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3] || 0) / 60);
  } catch (e) { return -date.getTimezoneOffset() / 60; }
}
function themeCoordinates(date) {
  const zone = systemTimeZone();
  if (TZ_COORDS[zone]) return { lat: TZ_COORDS[zone][0], lon: TZ_COORDS[zone][1], known: true };
  // The offset gives a usable longitude; latitude has to be assumed. 35° keeps
  // sunrise/sunset within about an hour of most populated regions.
  const offset = timeZoneOffsetHours(date || new Date());
  return { lat: 35, lon: Math.max(-180, Math.min(180, offset * 15)), known: false };
}
// NOAA-style approximation. Returns UTC Date objects, or null at polar day/night.
function solarEvents(date, lat, lon) {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000);
  const rad = Math.PI / 180;
  const B = 2 * Math.PI * (day - 81) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const decl = 23.44 * Math.sin(2 * Math.PI * (day - 81) / 365);
  const solarNoon = 12 - lon / 15 - eot / 60;
  const cosH = -Math.tan(lat * rad) * Math.tan(decl * rad);
  const toDate = h => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) + h * 3600000);
  if (!Number.isFinite(cosH)) return null;
  // cosH beyond ±1 means the sun never crosses the horizon that day.
  if (cosH < -1) return { polarDay: true, sunrise: null, sunset: null };
  if (cosH > 1) return { polarNight: true, sunrise: null, sunset: null };
  const hourAngle = Math.acos(cosH) / rad;
  return { sunrise: toDate(solarNoon - hourAngle / 15), sunset: toDate(solarNoon + hourAngle / 15) };
}
function systemPrefersDark() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  } catch (e) { return false; }
}
function resolvedTheme(now) {
  const mode = themeMode();
  if (mode === 'light' || mode === 'dark') return mode;
  // Auto follows the system appearance switch, which already includes the
  // operating system's own sunset-to-sunrise schedule when enabled there.
  if (mode === 'auto' && window.matchMedia) return systemPrefersDark() ? 'dark' : 'light';
  const t = now || new Date();
  const coords = themeCoordinates(t);
  const events = solarEvents(t, coords.lat, coords.lon);
  if (!events) return 'light';
  if (events.polarDay) return 'light';
  if (events.polarNight) return 'dark';
  return t >= events.sunrise && t < events.sunset ? 'light' : 'dark';
}
// The next moment the automatic theme is expected to change. The inline boot
// script in the HTML head reads it, so a dark page does not flash light first.
function themeNextChange(now) {
  const t = now || new Date();
  const coords = themeCoordinates(t);
  const events = solarEvents(t, coords.lat, coords.lon);
  if (!events || events.polarDay || events.polarNight) return 0;
  const sunrise = events.sunrise.getTime(), sunset = events.sunset.getTime();
  if (sunrise > t.getTime()) return sunrise;
  if (sunset > t.getTime()) return sunset;
  return sunrise + 86400000;
}
let themeTickTimer = null;
function applyTheme() {
  const theme = resolvedTheme();
  const root = document.documentElement;
  if (!root) return theme;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  root.style.colorScheme = theme;
  try {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121619' : '#f7f8f9');
  } catch (e) {}
  try {
    if (themeMode() === 'solar') {
      localStorage.setItem(THEME_RESOLVED_KEY, theme);
      localStorage.setItem(THEME_UNTIL_KEY, String(themeNextChange()));
    } else {
      localStorage.removeItem(THEME_RESOLVED_KEY);
      localStorage.removeItem(THEME_UNTIL_KEY);
    }
  } catch (e) {}
  if (!themeTickTimer) {
    themeTickTimer = setInterval(() => {
      if (themeMode() === 'solar') applyTheme();
    }, 60000);
  }
  try { if (typeof scheduleContrastGuard === 'function') scheduleContrastGuard(); } catch (e) {}
  return theme;
}

// ---- Automatic contrast guard -------------------------------------------
// The tokens above are the source of truth, but imported publications can
// carry their own inline colours and an element can still end up with dark
// ink on a dark background (or the reverse). After each theme change and each
// content render, measure the real text/background pair. Only when it misses
// the WCAG threshold, move the text lightness away from the background while
// keeping its hue, so the fix blends in instead of replacing the design.
const CONTRAST_NORMAL = 4.5;
const CONTRAST_LARGE = 3;
const contrastFixed = [];
let contrastTimer = 0;
let contrastLastRun = 0;
let contrastObserver = null;

function parseCssColor(value) {
  const s = String(value || '').trim();
  if (!s || s === 'transparent') return null;
  let m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some(n => !Number.isFinite(n))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = parseInt(h.slice(0, 6), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  return null;
}
function compositeColor(fg, bg) {
  const a = Math.max(0, Math.min(1, fg.a));
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}
function relativeLuminance(c) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function contrastRatio(a, b) {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function rgbToHsl(c) {
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = Math.round(l * 255); return { r: v, g: v, b: v, a: 1 }; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = t => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return { r: Math.round(hue(h + 1 / 3) * 255), g: Math.round(hue(h) * 255), b: Math.round(hue(h - 1 / 3) * 255), a: 1 };
}
function contrastReadableColor(fg, bg, need) {
  if (!fg || !bg) return null;
  if (contrastRatio(compositeColor(fg, bg), bg) >= need - 0.01) return null;
  const hsl = rgbToHsl(fg);
  const lighten = relativeLuminance(bg) < 0.5;
  let lo = lighten ? hsl.l : 0;
  let hi = lighten ? 1 : hsl.l;
  let best = null;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const candidate = hslToRgb(hsl.h, hsl.s, mid);
    if (contrastRatio(candidate, bg) >= need - 0.01) {
      best = candidate;
      if (lighten) hi = mid; else lo = mid;
    } else if (lighten) lo = mid; else hi = mid;
  }
  if (best) return best;
  // Mid-tone backgrounds can make both ends fail; pick whichever end wins.
  const white = { r: 255, g: 255, b: 255, a: 1 }, black = { r: 0, g: 0, b: 0, a: 1 };
  return contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
}
function effectiveBackgroundColor(el) {
  const stack = [];
  for (let n = el; n; n = n.parentElement) {
    let cs;
    try { cs = getComputedStyle(n); } catch (e) { return null; }
    // A gradient or photo makes the real backdrop unknowable, so leave it be.
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
    const c = parseCssColor(cs.backgroundColor);
    if (c && c.a > 0) { stack.push(c); if (c.a >= 0.999) break; }
  }
  let out = stack.length ? stack.pop() : { r: 255, g: 255, b: 255, a: 1 };
  while (stack.length) out = compositeColor(stack.pop(), out);
  return out;
}
function directTextOf(el) {
  let text = '';
  const nodes = el.childNodes || [];
  for (let i = 0; i < nodes.length; i++) if (nodes[i].nodeType === 3) text += nodes[i].nodeValue || '';
  text = text.trim();
  if (!text && /^(input|textarea)$/i.test(el.tagName || '')) text = String(el.value || el.placeholder || '').trim();
  return text;
}
function runContrastGuard() {
  if (typeof document === 'undefined' || !document.body || typeof getComputedStyle !== 'function') return;
  // Undo the previous pass first so a second pass measures the original design.
  for (const item of contrastFixed) {
    try {
      if (item.color) item.el.style.setProperty('color', item.color, item.priority);
      else item.el.style.removeProperty('color');
    } catch (e) {}
  }
  contrastFixed.length = 0;
  const all = document.body.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;
    if (!directTextOf(el)) continue;
    let cs;
    try { cs = getComputedStyle(el); } catch (e) { continue; }
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    if (cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color) continue;
    if (!el.getClientRects || el.getClientRects().length === 0) continue;
    let cumulative = 1;
    for (let n = el; n; n = n.parentElement) {
      const o = Number(getComputedStyle(n).opacity);
      if (Number.isFinite(o)) cumulative *= o;
      if (cumulative < 0.75) break;
    }
    if (cumulative < 0.75) continue;
    const fg = parseCssColor(cs.color);
    const bg = effectiveBackgroundColor(el);
    if (!fg || fg.a < 0.05 || !bg) continue;
    const size = parseFloat(cs.fontSize) || 16;
    const weight = parseInt(cs.fontWeight, 10) || 400;
    const need = size >= 24 || (size >= 18.66 && weight >= 700) ? CONTRAST_LARGE : CONTRAST_NORMAL;
    const fixed = contrastReadableColor({ ...fg, a: fg.a * cumulative }, bg, need);
    if (!fixed) continue;
    contrastFixed.push({ el, color: el.style.getPropertyValue('color'), priority: el.style.getPropertyPriority('color') });
    el.style.setProperty('color', `rgb(${fixed.r}, ${fixed.g}, ${fixed.b})`, 'important');
  }
}
function scheduleContrastGuard() {
  if (typeof document === 'undefined' || !document.body || typeof getComputedStyle !== 'function') return;
  if (contrastTimer) return;
  const run = () => { contrastTimer = 0; contrastLastRun = Date.now(); try { runContrastGuard(); } catch (e) {} };
  try {
    // A render loop can fire many mutations per second. Keep one pass before
    // the next paint but do not rescan more than about four times a second.
    const wait = 250 - (Date.now() - contrastLastRun);
    if (wait > 0) contrastTimer = setTimeout(run, wait);
    else if (typeof requestAnimationFrame === 'function') contrastTimer = requestAnimationFrame(run);
    else contrastTimer = setTimeout(run, 80);
  } catch (e) { contrastTimer = 0; }
}
function installContrastGuard() {
  if (typeof document === 'undefined' || !document.body) return;
  try {
    if (typeof MutationObserver === 'function' && !contrastObserver) {
      contrastObserver = new MutationObserver(list => {
        for (const m of list) if (m.type === 'childList' || m.type === 'characterData') { scheduleContrastGuard(); return; }
      });
      contrastObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  } catch (e) {}
  scheduleContrastGuard();
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installContrastGuard, { once: true });
  else installContrastGuard();
}

function themeModeLabel(mode) {
  return mode === 'light' ? t('浅色') : mode === 'dark' ? t('深色') : mode === 'solar' ? t('日出日落') : t('跟随系统');
}
// Called from the settings panel in 02-publication-catalog.js.
function addThemeSettings(group) {
  const field = document.createElement('div'); field.className = 'settings-field';
  const text = document.createElement('span'); text.className = 'settings-row-text';
  const title = document.createElement('strong'); title.textContent = t('主题');
  const small = document.createElement('small');
  const mode = themeMode();
  small.textContent = mode === 'auto'
    ? t('跟随系统外观设置；系统若设为自动，会按当地的日落时间切换。')
    : mode === 'solar'
      ? t('按本机时区估算的日出日落切换。')
      : t('已固定主题；选择“跟随系统”或“日出日落”后自动切换。');
  text.append(title, small);
  const seg = document.createElement('div'); seg.className = 'settings-seg';
  [['auto', t('跟随系统')], ['solar', t('日出日落')], ['light', t('浅色')], ['dark', t('深色')]].forEach(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.setAttribute('aria-pressed', value === mode ? 'true' : 'false');
    b.onclick = () => { setThemeMode(value); };
    seg.appendChild(b);
  });
  field.append(text, seg); group.appendChild(field);
}
Object.assign(I18N.en, {
  '主题': 'Theme',
  '跟随系统': 'System',
  '日出日落': 'Sunrise/sunset',
  '浅色': 'Light',
  '深色': 'Dark',
  '跟随系统外观设置；系统若设为自动，会按当地的日落时间切换。': 'Follow the system appearance setting; if the system is set to automatic, it switches at local sunset.',
  '按本机时区估算的日出日落切换。': 'Switch at sunrise and sunset estimated from this device\'s time zone.',
  '已固定主题；选择“跟随系统”或“日出日落”后自动切换。': 'The theme is fixed. Choose System or Sunrise/sunset to switch automatically.'
});
Object.assign(I18N.ja, {
  '主题': 'テーマ',
  '跟随系统': 'システム',
  '日出日落': '日の出・日の入り',
  '浅色': 'ライト',
  '深色': 'ダーク',
  '跟随系统外观设置；系统若设为自动，会按当地的日落时间切换。': 'システムの外観設定に従います。システムを自動にしている場合は、その地域の日の入りで切り替わります。',
  '按本机时区估算的日出日落切换。': 'この端末のタイムゾーンから推定した日の出・日の入りで切り替えます。',
  '已固定主题；选择“跟随系统”或“日出日落”后自动切换。': 'テーマは固定されています。「システム」または「日の出・日の入り」を選ぶと自動で切り替わります。'
});
Object.assign(I18N.ko, {
  '主题': '테마',
  '跟随系统': '시스템',
  '日出日落': '일출/일몰',
  '浅色': '라이트',
  '深色': '다크',
  '跟随系统外观设置；系统若设为自动，会按当地的日落时间切换。': '시스템 화면 모드를 따릅니다. 시스템이 자동이면 해당 지역의 일몰에 맞춰 전환됩니다.',
  '按本机时区估算的日出日落切换。': '이 기기의 시간대에서 추정한 일출과 일몰에 맞춰 전환합니다.',
  '已固定主题；选择“跟随系统”或“日出日落”后自动切换。': '테마가 고정되어 있습니다. 시스템 또는 일출/일몰을 선택하면 자동으로 전환됩니다.'
});
try { applyTheme(); } catch (e) {}
try {
  const scheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  if (scheme && scheme.addEventListener) scheme.addEventListener('change', () => { if (themeMode() === 'auto') applyTheme(); });
  else if (scheme && scheme.addListener) scheme.addListener(() => { if (themeMode() === 'auto') applyTheme(); });
} catch (e) {}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') applyTheme(); });
window.addEventListener('pageshow', () => applyTheme());
