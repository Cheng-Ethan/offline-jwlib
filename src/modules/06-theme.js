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
  return theme;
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
