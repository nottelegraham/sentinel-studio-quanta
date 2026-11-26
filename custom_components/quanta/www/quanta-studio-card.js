/* Sentinel Studio for Quanta: Home Assistant card. Pairs with the "quanta" integration. */
const CARD_VERSION = '0.3.7';
// Icon "sentinel-studio:quanta" (Quanta's Q, used with permission) for dashboards, buttons and
// the sidebar. Shared "sentinel-studio" icon set: other Sentinel Studio integrations add to
// window.__sentinelStudioIcons. The glowing tile version is served at /quanta_static/quanta-icon.png.
(() => {
  const icons = (window.__sentinelStudioIcons = window.__sentinelStudioIcons || {});
  icons.quanta = { viewBox: '198.5 275 224 224', path: 'M321.809 463.294 L321.879 495.193 L296.052 495.323 L296.141 462.765 C281.085 460.429 267.373 455.446 254.527 447.227 C237.299 436.205 224.284 418.53 218.161 399.106 C198.084 335.409 247.471 277.791 312.031 278.597 C377.398 279.413 425.388 341.364 401.047 404.345 C394.157 422.172 381.668 437.557 365.607 447.943 C352.283 456.56 337.46 461.269 321.809 463.294 Z M321.844 435.577 C343.346 429.606 361.424 418.169 370.568 396.911 C388.964 354.15 357.775 306.427 311.249 306.106 C297.973 306.014 284.951 309.856 273.875 317.162 C237.365 341.243 235.502 392.827 268.366 420.837 C276.505 427.775 286.012 431.892 296.136 435.004 L296.007 392.275 L321.902 392.361 Z' };
  window.customIcons = window.customIcons || {};
  window.customIcons['sentinel-studio'] = {
    getIcon: async (name) => window.__sentinelStudioIcons[name] || { path: '' },
    getIconList: async () => Object.keys(window.__sentinelStudioIcons).map((name) => ({ name })),
  };
})();
const PICK_KEY = 'quanta-studio-controller';
const TAG = 'QUANTA-STUDIO';
const GCOL = ['#2c6fe0', '#9aa8b2', '#d29c00', '#e0731c', '#0aa3b8', '#4b3db8', '#3f9a3a', '#d0479a', '#8c4fd1', '#c9372c', '#79a8f2', '#c4ccd2'];
const MAX_GROUPS = 8, MAX_POINTS = 16, MAX_PHOTOS = 12, FULL = 1000;
const FIXTURES = {
  none: { label: 'Nothing plugged in', sides: 0, watts: [0, 0] },
  altair_210: { label: 'Altair 210', sides: 2, watts: [150, 60], names: ['Blue', 'White'] },
  altair_100: { label: 'Altair 100', sides: 2, watts: [70, 30], names: ['Blue', 'White'] },
  atlas: { label: 'Atlas', sides: 1, watts: [240, 0] },
  helix_ts: { label: 'Helix Tropic Sun', sides: 1, helix: true },
  helix_rcd: { label: 'Helix Reef Crest Daylight', sides: 1, helix: true },
  helix_mb: { label: 'Helix Meso Blue', sides: 1, helix: true },
  other: { label: '3rd-party equipment', sides: 2 },
};
const HELIX_W = [38, 57, 74, 92, 111];
const STATUS = { ok: ['ok', 'Connected'], no_load: ['warn', 'No light detected'], short: ['bad', 'Cable short'],
  unknown: ['idle', 'Checked at 10–90%'], unmonitored: ['idle', 'Not monitored'], idle: ['idle', 'Not in use'] };
const IANA_TZ = { 'America/New_York': 'EST5EDT,M3.2.0,M11.1.0', 'America/Detroit': 'EST5EDT,M3.2.0,M11.1.0', 'America/Chicago': 'CST6CDT,M3.2.0,M11.1.0',
  'America/Denver': 'MST7MDT,M3.2.0,M11.1.0', 'America/Phoenix': 'MST7', 'America/Los_Angeles': 'PST8PDT,M3.2.0,M11.1.0',
  'America/Anchorage': 'AKST9AKDT,M3.2.0,M11.1.0', 'Pacific/Honolulu': 'HST10', 'Europe/London': 'GMT0BST,M3.5.0/1,M10.5.0',
  'Europe/Berlin': 'CET-1CEST,M3.5.0,M10.5.0/3', 'Europe/Paris': 'CET-1CEST,M3.5.0,M10.5.0/3', 'Europe/Amsterdam': 'CET-1CEST,M3.5.0,M10.5.0/3',
  'Europe/Rome': 'CET-1CEST,M3.5.0,M10.5.0/3', 'Europe/Madrid': 'CET-1CEST,M3.5.0,M10.5.0/3', 'Australia/Sydney': 'AEST-10AEDT,M10.1.0,M4.1.0/3',
  'Australia/Melbourne': 'AEST-10AEDT,M10.1.0,M4.1.0/3', UTC: 'UTC0', 'Etc/UTC': 'UTC0' };
const RESETS = { power_on: 'Power on', sw: 'Restart', panic: 'After a crash', brownout: 'Low supply voltage' };

/* ---------- controller math (same integer steps as the controller) ---------- */
function curveAt(pts, sec) {
  if (!pts || !pts.length) return 0;
  if (pts.length === 1) return pts[0][1];
  const t = ((sec % 86400) + 86400) % 86400;
  let a = pts.length - 1;
  pts.forEach((p, i) => { if (p[0] * 60 <= t) a = i; });
  const b = (a + 1) % pts.length;
  const ta = pts[a][0] * 60; let tb = pts[b][0] * 60;
  if (tb <= ta) tb += 86400;
  const tt = t < ta ? t + 86400 : t, span = tb - ta;
  const f = span ? Math.trunc((tt - ta) * 1000 / span) : 0;
  return Math.trunc(pts[a][1] + (pts[b][1] - pts[a][1]) * f / 1000);
}
function gInt(c, i) {
  const G = c.groups[i];
  const a = (!c.expert && c.aqs && c.aqs[G.aq]) || c;
  return G.inten || a.intensity || 100;
}
function acclFactor(c, epoch) {
  const a = c.accl || {};
  if (!a.on || !a.days) return 1000;
  if (epoch <= a.start) return a.startPct * 10;
  const el = epoch - a.start, tot = a.days * 86400;
  if (el >= tot) return 1000;
  return Math.trunc(a.startPct * 10 + (1000 - a.startPct * 10) * el / tot);
}
function inUse(c, ch) {
  const J = c.jacks[ch >> 1], fx = J.fixture;
  if (fx === 'none') return false;
  if (fx === 'other') return J.ch[ch & 1].group >= 0;
  return (ch & 1) === 0 || (FIXTURES[fx] || {}).sides === 2;
}
function channelLevel(c, gl, ch) {
  if (!inUse(c, ch)) return 0;
  const k = c.jacks[ch >> 1].ch[ch & 1], g = k.group;
  if (g < 0 || g >= c.groups.length) return 0;
  let v = Math.trunc(gl[g] * k.trim / 100);
  if (!v) return 0;
  if (v < c.floor * 10) v = c.floor * 10;
  return Math.min(1000, v);
}
function sideWatts(J, s) {
  if (Array.isArray(J.watts) && (J.watts[0] || J.watts[1])) return +J.watts[s] || 0;
  const F = FIXTURES[J.fixture] || {};
  if (F.helix) return s ? 0 : HELIX_W[J.len | 0] || HELIX_W[0];
  return (F.watts || [0, 0])[s];
}
function productWatts(fx, len) {
  const F = FIXTURES[fx] || {};
  if (F.helix) return [HELIX_W[len | 0] || HELIX_W[0], 0];
  return (F.watts || [0, 0]).slice();
}
function dayStats(pts) {
  let on = 0, sum = 0, peak = 0;
  for (let m = 0; m < 1440; m += 5) { const v = curveAt(pts, m * 60); if (v > 0) on += 5; sum += v * 5; peak = Math.max(peak, v); }
  return { on, full: sum / 1000 / 60, peak };
}
function onOff(pts) { // per minute: when it rises from zero, when it reaches zero, minutes at zero
  let up = null, down = null, dark = 0;
  for (let m = 0; m < 1440; m++) {
    const a = curveAt(pts, ((m + 1439) % 1440) * 60), b = curveAt(pts, m * 60);
    if (b === 0) dark++;
    if (a === 0 && b > 0) up = m;
    if (a > 0 && b === 0) down = m;
  }
  return { up, down, dark };
}

/* ---------- seasonal math (same as the integration's seasonal_math.py) ---------- */
const DEFAULT_TABLE = [['01-04', 66, 78], ['01-19', 68, 79], ['02-04', 70, 81], ['02-19', 74, 83], ['03-06', 78, 86], ['03-21', 82, 88],
  ['04-05', 87, 91], ['04-21', 91, 94], ['05-06', 94, 96], ['05-21', 97, 98], ['06-05', 99, 99], ['06-21', 100, 100],
  ['07-06', 99, 99], ['07-21', 97, 98], ['08-05', 95, 96], ['08-20', 91, 94], ['09-05', 87, 91], ['09-20', 83, 89],
  ['10-05', 78, 86], ['10-20', 74, 83], ['11-04', 70, 81], ['11-20', 68, 79], ['12-05', 66, 78], ['12-20', 66, 78]];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const REEFS = [['keys', 'Florida Keys, USA', 24.63], ['redsea', 'Red Sea, Ras Mohammed, Egypt', 27.73], ['bonaire', 'Bonaire, Caribbean', 12.15],
  ['gbr', 'Great Barrier Reef, Cairns, Australia', -16.92], ['raja', 'Raja Ampat, Indonesia', -0.5]];
const doy = md => { const [m, d] = md.split('-').map(Number); return Math.round((Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / 864e5); };
const mdLabel = md => MON[+md.slice(0, 2) - 1] + ' ' + md.slice(3);
const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const todayDoy = () => { const n = new Date(); return Math.min(364, Math.round((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(n.getFullYear(), 0, 1)) / 864e5)); };
function sFactors(table, t) {
  const rows = table.map(r => [doy(r[0]), +r[1], +r[2]]).sort((a, b) => a[0] - b[0]);
  if (!rows.length) return [100, 100];
  const before = rows.filter(r => r[0] <= t), after = rows.filter(r => r[0] > t);
  const a = before.length ? before[before.length - 1] : rows[rows.length - 1], b = after.length ? after[0] : rows[0];
  const span = (((b[0] - a[0]) % 365) + 365) % 365 || 365, f = ((((t - a[0]) % 365) + 365) % 365) / span;
  return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
function sTransform(pts, mode, mid, br, du) {
  const out = pts.map(([m, v]) => {
    if (mode !== 'fixed') m = clamp(Math.round(mid + (m - mid) * du / 100), 0, 1439);
    if (mode === 'both') v = clamp(Math.round(v * br / 100), 0, 1000);
    return [m, v];
  });
  let last = -1; out.forEach(p => { if (p[0] <= last) p[0] = Math.min(1439, last + 1); last = p[0]; });
  return out;
}
function sAutofill(longest, mb, md) { // standard seasonal autofill
  let e = doy(longest); const out = [];
  for (let a = 0; a < 24; a++) {
    const dt = new Date(Date.UTC(2001, 0, 1 + Math.trunc(e))), c = (Math.cos(a / 24 * 6.28) + 1) / 2;
    out.push([String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' + String(dt.getUTCDate()).padStart(2, '0'), Math.trunc(c * (100 - mb) + mb), Math.trunc(c * (100 - md) + md)]);
    e += 365 / 24; if (e >= 365) e -= 365;
  }
  return out.sort((x, y) => doy(x[0]) - doy(y[0]));
}
function reefTable(key, dates) { // day length vs longest day; noon sun angle (sine) vs highest
  if (key === 'default') return DEFAULT_TABLE.map(r => r.slice());
  const lat = REEFS.find(r => r[0] === key)[2] * Math.PI / 180, h0 = -0.833 * Math.PI / 180;
  const dec = n => -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365) * Math.PI / 180;
  const len = n => { const d = dec(n); return Math.acos(Math.max(-1, Math.min(1, (Math.sin(h0) - Math.sin(lat) * Math.sin(d)) / (Math.cos(lat) * Math.cos(d))))); };
  const sun = n => Math.cos(lat - dec(n));
  let mL = 0, mB = 0; for (let n = 0; n < 365; n++) { mL = Math.max(mL, len(n)); mB = Math.max(mB, sun(n)); }
  return dates.map(md => { const n = doy(md); return [md, Math.round(sun(n) / mB * 100), Math.round(len(n) / mL * 100)]; });
}
const KIND_COLOR = { Blue: 0, White: 1, Atlas: 2, 'Tropic Sun': 3, 'Reef Crest': 4, 'Meso Blue': 5, 'Channel 1': 6, 'Channel 2': 7 };
const KIND_OF = { helix_ts: 'Tropic Sun', helix_rcd: 'Reef Crest', helix_mb: 'Meso Blue', atlas: 'Atlas' };
function kindOf(J, sd) { const F = FIXTURES[J.fixture] || {}; return F.names ? F.names[sd] : J.fixture === 'other' ? `Channel ${sd + 1}` : KIND_OF[J.fixture] || F.label; }
function shapeOf(pts) { // a simple day that describes a curve: on, off, ramp, peak
  const st = dayStats(pts), oo = onOff(pts);
  if (oo.up == null || oo.down == null || oo.down <= oo.up) return { on: 540, off: 1260, ramp: 120, peak: Math.round((st.peak || 600) / 10) };
  let reach = oo.up; for (let m = oo.up; m < oo.down; m++) if (curveAt(pts, m * 60) >= st.peak) { reach = m; break; }
  return { on: oo.up, off: oo.down, ramp: clamp(reach - oo.up, 0, Math.floor((oo.down - oo.up) / 2)), peak: Math.round(st.peak / 10) };
}
function shapePoints(sh) {
  const p = clamp(Math.round(sh.peak * 10), 0, 1000);
  const r = Math.max(1, sh.ramp);
  return [[sh.on, 0], [sh.on + r, p], [sh.off - r, p], [sh.off, 0]];
}

/* ---------- helpers ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pct = v => `${Math.round(v / 10)}%`;
const pct1 = v => `${(Math.round(v) / 10).toFixed(1).replace(/\.0$/, '')}%`;
const hhmm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const hm = mins => { mins = Math.round(mins); const h = Math.floor(mins / 60), m = mins % 60; return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`; };
const ago = s => { s = Math.max(0, Math.round(s)); if (s < 90) return `${s} s ago`; if (s < 5400) return `${Math.round(s / 60)} min ago`; if (s < 172800) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} days ago`; };
const dur = s => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
const fmtDate = (t, withTime = true) => new Date(t * 1000).toLocaleString([], withTime ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { year: 'numeric', month: 'short', day: 'numeric' });
const colorOf = (c, ch) => { const J = c.jacks[ch >> 1], F = FIXTURES[J.fixture] || {}; return F.names ? F.names[ch & 1] : J.fixture === 'other' ? `Channel ${(ch & 1) + 1}` : ''; };
const jName = (J, j) => !J.name || /^Output \d+$/.test(J.name) ? `Connector ${j + 1}` : J.name;
const setJName = (c, j, name) => { c.jacks[j].name = name; (c.aqs || []).forEach(aq => { const k = (aq.outs || []).indexOf(j); if (k >= 0 && Array.isArray(aq.outNames)) { while (aq.outNames.length <= k) aq.outNames.push(null); aq.outNames[k] = name; } }); };
const chLabel = (c, ch) => { const J = c.jacks[ch >> 1], col = colorOf(c, ch); return `${jName(J, ch >> 1)}${col ? ` (${col})` : ''}`; };


const STYLE = `
:host{
  --bg:#f4f6f8; --panel:#ffffff; --panel-2:#f3f5f8; --line:#e1e6ec; --line-2:#cfd7e0;
  --fg:#17212b; --muted:#5d6b7a; --faint:#8a97a5;
  --acc:#0b6e99; --acc-ink:#ffffff; --acc-soft:rgba(11,110,153,.10);
  --ok:#2e9e62; --warn:#c98a12; --bad:#cf3f32; --info:#3a7bd5; --idle:#9aa6b2;
  --grid:rgba(23,33,43,.07); --chart-bg:#fbfcfd;
  --display:"Barlow Semi Condensed","Arial Narrow",system-ui,sans-serif;
  --body:var(--ha-font-family-body,Roboto,system-ui,-apple-system,"Segoe UI",sans-serif);
  --mono:"IBM Plex Mono",ui-monospace,"SF Mono",Menlo,monospace;
  display:block;color-scheme:light}
*{box-sizing:border-box} [hidden]{display:none!important}
ha-card{background:var(--bg);overflow:visible;border-radius:12px}
.wrap{padding:16px;display:flex;flex-direction:column;gap:14px;font:14px/1.5 var(--body);color:var(--fg)}
.box{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px;min-width:0}
h2{font:600 12.5px/1.2 var(--body);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0}
h3{font:600 12px var(--body);color:var(--muted);margin:0 0 6px;letter-spacing:.04em;text-transform:uppercase}
.num{font-family:var(--mono);font-variant-numeric:tabular-nums}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer}
button:disabled{cursor:not-allowed;opacity:.45}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.muted{color:var(--muted)} .faint{color:var(--faint)}
a{color:var(--acc)}
.top{display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap}
.brand{font:700 24px/1 var(--display);letter-spacing:.01em}
.brand b{color:var(--acc)}
.dev{color:var(--muted);font-size:13px}
.ver{color:var(--faint);font-size:11.5px;font-variant-numeric:tabular-nums}
.spacer{flex:1}
.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:99px;border:1px solid var(--line-2);background:var(--panel);font-size:12.5px;white-space:nowrap}
.pill i{width:8px;height:8px;border-radius:50%;background:var(--ok)}
.pill.ovr i{background:var(--acc)} .pill.bad i{background:var(--bad)} .pill.warn i{background:var(--warn)}
.clock{font:600 20px/1 var(--display);font-variant-numeric:tabular-nums}
.linkbtn{background:none;border:0;padding:0;color:var(--acc);font-size:12.5px;text-decoration:underline}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
.tab{background:transparent;border:0;border-bottom:2px solid transparent;padding:8px 13px 9px;font:600 14px var(--body);color:var(--muted);display:inline-flex;align-items:center;gap:7px;white-space:nowrap}
.tab:hover{color:var(--fg)}
.tab[aria-selected="true"]{color:var(--fg);border-bottom-color:var(--acc)}
.badge{font:600 11px/1 var(--mono);padding:3px 6px;border-radius:99px;background:var(--warn);color:#fff}
.badge.bad{background:var(--bad)}
.panel{display:flex;flex-direction:column;gap:14px}
.g2{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:14px;align-items:start}
.g3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.g4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.hd .r{margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.stat .v{font:600 30px/1 var(--display);font-variant-numeric:tabular-nums}
.stat .u{font:500 16px var(--display);color:var(--muted);margin-left:2px}
.stat .l{font-size:12px;color:var(--muted);margin-top:4px}
.glv{display:flex;flex-direction:column;gap:14px}
.schgrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}
.lvl{display:flex;align-items:center;gap:12px}
.lvl h2{margin:0;flex:none;width:118px}
.lvl input[type=range]{flex:1}
.lvl .lv{font:600 15px var(--display);min-width:52px;text-align:right;margin-left:auto}
.lvl.acl{margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
.aclrow{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,.8fr) minmax(0,1.4fr) auto;gap:8px;align-items:end;margin-top:10px}
.aclrow .btn{height:36px}
@media (max-width:520px){.aclrow{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.ptable input.interp{color:var(--faint);border-style:dashed}
.ptable th{font:600 11.5px var(--body);color:var(--muted);text-align:left;padding:0 4px 4px;white-space:nowrap}
.schlist{display:flex;flex-direction:column;gap:12px}
.schrow{display:grid;grid-template-columns:28px minmax(0,1fr) 28px;gap:4px 8px;align-items:center}
.schrow .schst{grid-column:2/-1;font-size:12px;color:var(--muted)}
.cdot{width:24px;height:24px;border-radius:50%;border:2px solid var(--panel);box-shadow:0 0 0 1px var(--line-2);padding:0}
.schgrid .hd .gsel{flex:1;min-width:0}
.masonry{columns:2 380px;column-gap:14px}
.masonry>.box{break-inside:avoid;margin-bottom:14px;display:block}
.seagrid{display:grid;grid-template-columns:minmax(0,2fr) minmax(280px,1fr);gap:14px;align-items:stretch}
.seagrid>.panel>.box:last-child{flex:1}
.empties{display:flex;flex-direction:column;gap:8px}
.empty{display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;align-items:center}
.empty b{font:700 16px var(--display)}
.nowgrid{display:grid;grid-template-columns:minmax(290px,1fr) minmax(0,2.1fr);grid-template-areas:"live chart" "ctl chart";gap:14px;align-items:start}
.nlive{grid-area:live} .nchart{grid-area:chart;align-self:stretch} .nctl{grid-area:ctl}
.cbar{display:flex;flex-direction:column;gap:5px}
.cbh{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13.5px;font-weight:600}
.cbh span{display:inline-flex;align-items:center;gap:8px}
.cbh b{font:600 26px/1 var(--display)}
.cbar .s{font-size:11.5px;color:var(--muted)}
.kpis{display:flex;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
.kpi{flex:1;display:flex;flex-direction:column;gap:1px;background:var(--panel-2);border-radius:8px;padding:8px 10px}
.kpi small{font-size:11.5px;color:var(--muted)} .kpi b{font:600 20px/1.1 var(--display)}
.picrowc{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:12.5px}
.nctl .ovr{margin:0 0 4px}
.lgrp{display:flex;flex-direction:column;gap:10px}
.lh{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;font-size:14px}
.lh .faint{font-size:12px}
.gl{display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:10px;align-items:center}
.sw{width:12px;height:12px;border-radius:3px;display:inline-block;flex:none}
.gl .n{font-weight:600;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gl .p{font:600 22px/1 var(--display);font-variant-numeric:tabular-nums;text-align:right;min-width:4ch}
.gl .s{grid-column:2/4;font-size:11.5px;color:var(--muted);margin-top:-6px}
.track{height:6px;background:var(--panel-2);border-radius:3px;overflow:hidden;grid-column:2/4}
.track div{height:100%;border-radius:3px}
.seg{display:inline-flex;border:1px solid var(--line-2);border-radius:8px;overflow:hidden;background:var(--panel-2)}
.seg button{border:0;background:transparent;padding:6px 14px;font-size:13px;font-weight:600;color:var(--muted)}
.seg button+button{border-left:1px solid var(--line-2)}
.seg button.on{background:var(--acc);color:var(--acc-ink)}
.sl{display:grid;grid-template-columns:minmax(80px,1fr) minmax(120px,2.2fr) 52px;gap:10px;align-items:center;margin-top:10px}
.sl label{font-size:13px;display:flex;gap:7px;align-items:center;min-width:0}
.sl label span{overflow:hidden;text-overflow:ellipsis}
.sl .val{font:600 18px/1 var(--display);font-variant-numeric:tabular-nums;text-align:right}
input[type=range]{accent-color:var(--acc);width:100%;margin:0}
.chips{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12.5px;color:var(--muted);margin-top:10px}
.chip{padding:4px 11px;border-radius:99px;border:1px solid var(--line-2);background:var(--panel);font-size:12.5px;display:inline-flex;align-items:center;gap:6px}
.chip.on{background:var(--acc);color:var(--acc-ink);border-color:var(--acc)}
.ovr{display:flex;align-items:center;gap:10px;margin-top:12px;padding:9px 12px;border-radius:8px;background:var(--acc-soft);font-size:13px;flex-wrap:wrap}
.ovr .btn{margin-left:auto}
.btn{border:1px solid var(--line-2);background:var(--panel);border-radius:7px;padding:6px 13px;font-size:13px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.btn:hover:not(:disabled){border-color:var(--acc)}
.btn.pri{background:var(--acc);border-color:var(--acc);color:var(--acc-ink);font-weight:600}
.btn.danger{border-color:var(--bad);color:var(--bad)}
.btn.sm{padding:3px 9px;font-size:12px}
.pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-top:10px}
.pic{border:1px solid var(--line-2);border-radius:8px;padding:9px 11px;background:var(--panel);text-align:left;min-width:0}
.pic:hover{border-color:var(--acc)}
.pic.on{border-color:var(--acc);background:var(--acc-soft)}
.pic b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pic small{display:block;color:var(--muted);font-size:11.5px}
.mini{display:flex;gap:2px;height:16px;align-items:flex-end;margin-top:6px}
.mini i{flex:1;border-radius:1px;min-height:1px}
.chartwrap{position:relative;background:var(--chart-bg);border:1px solid var(--line);border-radius:8px;overflow:hidden}
svg.chart{display:block;width:100%;touch-action:none;user-select:none;-webkit-user-select:none}
svg.chart.view{touch-action:pan-y}
.legend{display:flex;gap:6px 12px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:8px;align-items:center}
.legend span{display:inline-flex;align-items:center;gap:5px}
.legend i{width:16px;height:0;border-top:2px solid;display:inline-block}
.legend i.d{border-top-style:dashed}
.note{font-size:12px;color:var(--muted);margin:8px 0 0}
table.t{width:100%;border-collapse:collapse;font-size:13px}
table.t th{font:600 11.5px var(--body);text-transform:uppercase;letter-spacing:.04em;color:var(--muted);text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
table.t td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
table.t tr:last-child td{border-bottom:0}
table.t .r{text-align:right}
.st{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.st i{width:8px;height:8px;border-radius:50%;background:var(--idle)}
.st.ok i{background:var(--ok)} .st.warn i{background:var(--warn)} .st.bad i{background:var(--bad)}
.gsel{display:flex;gap:6px;flex-wrap:wrap}
.gbtn{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:8px;border:1px solid var(--line-2);background:var(--panel);font-size:13px;font-weight:600}
.gbtn.on{border-color:var(--fg);box-shadow:inset 0 0 0 1px var(--fg)}
.f{display:flex;flex-direction:column;gap:4px;min-width:0}
.f>span{font-size:11.5px;color:var(--muted);letter-spacing:.02em}
.f input,.f select,.inp{width:100%;background:var(--panel);border:1px solid var(--line-2);border-radius:7px;padding:7px 9px;min-width:0}
.f input:focus,.f select:focus,.inp:focus{border-color:var(--acc);outline:none}
.row{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap}
.row>.f{flex:1 1 120px}
.ptable{width:100%;border-collapse:collapse;font-size:13px}
.ptable td{padding:3px 4px}
.ptable input{width:100%;background:var(--panel);border:1px solid var(--line-2);border-radius:6px;padding:5px 7px;font-family:var(--mono)}
.ptable tr.sel td{background:var(--acc-soft)}
.ptable tr.sel td:first-child{border-radius:6px 0 0 6px} .ptable tr.sel td:last-child{border-radius:0 6px 6px 0}
.x{border:0;background:none;color:var(--faint);font-size:18px;line-height:1;padding:2px 6px}
.x:hover{color:var(--bad)}
.swatches{display:flex;gap:5px;flex-wrap:wrap}
.swatches button{width:22px;height:22px;border-radius:6px;border:2px solid transparent;padding:0}
.swatches button.on{border-color:var(--fg)}
.tgl{display:inline-flex;align-items:center;gap:8px;background:none;border:0;padding:0;font-size:13px}
.tgl .k{width:34px;height:20px;border-radius:99px;background:var(--line-2);position:relative;transition:background .15s;flex:none}
.tgl .k::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:left .15s}
.tgl[aria-checked="true"] .k{background:var(--acc)}
.tgl[aria-checked="true"] .k::after{left:16px}
.outs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}
.out .hd b{font:700 20px/1 var(--display)}
.side{border-top:1px solid var(--line);padding-top:10px;margin-top:10px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:end}
.side .ttl{grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;flex-wrap:wrap}
.side .ttl .r{margin-left:auto;font-weight:400;color:var(--muted);font-size:12.5px}
.cnt{display:inline-flex;align-items:center;border:1px solid var(--line-2);border-radius:7px;overflow:hidden}
.cnt button{border:0;background:var(--panel-2);width:30px;height:32px;font-size:16px}
.cnt span{min-width:34px;text-align:center;font-family:var(--mono)}
.chks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.chk{display:grid;grid-template-columns:4px 1fr;gap:10px;background:var(--panel-2);border-radius:8px;overflow:hidden}
.chk .sev{background:var(--info)} .chk.warn .sev{background:var(--warn)} .chk.ok .sev{background:var(--ok)} .chk.bad .sev{background:var(--bad)}
.chk .c{padding:9px 10px 10px 0}
.chk b{display:block;font-size:13.5px;font-weight:600}
.chk span{font-size:12.5px;color:var(--muted)}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;font-size:13px}
.kv dt{color:var(--muted)} .kv dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.log{list-style:none;margin:0;padding:0;font-size:13px;max-height:340px;overflow:auto}
.log li{display:grid;grid-template-columns:130px 1fr;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)}
.log li:last-child{border-bottom:0}
.lc{display:grid;grid-template-columns:10px 56px 56px 56px;justify-content:start;gap:2px 8px;align-items:center;padding:2px 0;font-size:13px}
.narshow{display:none;margin-top:4px}
.lc i{width:9px;height:9px;border-radius:50%}
.lc b{text-align:right;font-weight:600}
.lc .lsch{grid-column:2/-1;font-size:11.5px;margin-top:-2px}
.savebar{position:sticky;bottom:10px;z-index:5;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:11px 14px;border-radius:10px;background:var(--fg);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.18)}
.savebar .muted{color:#c3ccd6}
.savebar .b{margin-left:auto;display:flex;gap:8px}
.savebar .btn{background:transparent;color:#fff;border-color:#5b6876}
.savebar .btn.pri{background:#fff;color:var(--fg);border-color:#fff}
.warnbox{padding:10px 12px;border-radius:8px;background:#fff6e5;border:1px solid #f0d9a6;font-size:13px}
.errbox{padding:10px 12px;border-radius:8px;background:#fdecea;border:1px solid #f3c2bc;color:#8a2a20;font-size:13px}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--fg);color:#fff;padding:9px 16px;border-radius:8px;font-size:13px;z-index:20;box-shadow:0 6px 18px rgba(0,0,0,.2);max-width:90vw}
.pick{display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.prog{height:8px;background:var(--panel-2);border-radius:4px;overflow:hidden;margin-top:8px}
.prog div{height:100%;background:var(--acc)}
.picedit{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;align-items:start}
.picrow{border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--panel)}
.picrow .hd{margin-bottom:4px}
.wiz .wprog{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin:-4px 0 14px;padding-bottom:4px}
.wdot{display:flex;align-items:center;gap:6px;border:0;background:none;padding:4px 8px 4px 4px;border-radius:99px;font-size:12.5px;color:var(--muted);white-space:nowrap}
.wdot b{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--panel-2);border:1px solid var(--line-2);font:600 11.5px var(--mono);color:var(--muted)}
.wdot.done b{background:var(--acc-soft);border-color:var(--acc);color:var(--acc)} .wdot.on{color:var(--fg);font-weight:600;background:var(--acc-soft)} .wdot.on b{background:var(--acc);border-color:var(--acc);color:#fff}
.wdot:disabled{opacity:1;cursor:default}
.wbody h2{font:700 22px/1.2 var(--display);text-transform:none;letter-spacing:0;color:var(--fg);margin:0 0 6px}
.wbody .lead{margin:0 0 14px;color:var(--muted);font-size:14px;max-width:720px}
.wnav{display:flex;gap:8px;align-items:center;margin-top:18px;padding-top:14px;border-top:1px solid var(--line)}
.wlist{display:flex;flex-direction:column;gap:8px;max-width:420px}
.wsched{margin-top:10px;background:var(--panel-2)}
.ttable{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px 20px}
.tcol{display:flex;flex-direction:column;gap:2px;min-width:0}
.trow{display:grid;grid-template-columns:50px minmax(0,1fr) minmax(0,1fr);gap:6px;align-items:center;font-size:13px;padding:1px 8px;border-radius:6px}
.trow input::-webkit-inner-spin-button,.trow input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.trow input{-moz-appearance:textfield;appearance:textfield;width:100%;background:transparent;border:1px solid transparent;border-bottom-color:var(--line);border-radius:4px;padding:4px 6px;text-align:right;font-family:var(--mono)}
.trow input:hover{border-color:var(--line-2)} .trow input:focus{border-color:var(--acc);outline:none;background:var(--panel)}
.trow.hd{color:var(--muted);font-size:11px;padding-bottom:4px} .trow.hd span:not(:first-child){text-align:right;padding-right:7px}
.trow.cur{background:var(--acc-soft)} .trow.cur span{color:var(--acc);font-weight:600}
@media (max-width:860px){.schgrid,.seagrid{grid-template-columns:minmax(0,1fr)} .nowgrid{grid-template-columns:minmax(0,1fr);grid-template-areas:"live" "chart" "ctl"} .g2,.outs{grid-template-columns:minmax(0,1fr)} .g4{grid-template-columns:repeat(2,minmax(0,1fr))} .g3{grid-template-columns:minmax(0,1fr)} .ttable{grid-template-columns:minmax(0,1fr)}}
@media (max-width:520px){.wrap{padding:10px;gap:10px} .box{padding:12px} .brand{font-size:21px} .side{grid-template-columns:repeat(2,minmax(0,1fr))}
  .log li{grid-template-columns:1fr;gap:0} .nar{display:none} .narshow{display:block} .kpis{gap:6px} .kpi{padding:7px 8px} .kpi b{font-size:17px} .side{grid-template-columns:repeat(3,minmax(0,1fr))} .tab{padding:8px 10px 9px;font-size:13.5px} .stat .v{font-size:26px}}
`;

const TABS = [['now', 'Now'], ['schedule', 'Schedule'], ['seasons', 'Seasons'], ['outputs', 'Lights'], ['pictures', 'Pictures'], ['health', 'Health'], ['settings', 'Settings'], ['setup', 'Setup Wizard']];

const MARKUP = `
<ha-card><div class="wrap" id="wrap">
  <div class="top">
    <div class="brand">Sentinel Studio <b>Quanta</b></div>
    <span class="dev" id="dev"></span>
    <button class="linkbtn" id="switchCtl" hidden>Switch controller</button>
    <span class="spacer"></span>
    <span class="pill" id="modePill"><i></i><span id="modeTxt">…</span></span>
    <span class="clock num" id="clock" title="Controller clock">--:--</span>
    <span class="ver">v${CARD_VERSION}</span>
  </div>
  <div id="msg"></div>
  <nav class="tabs" role="tablist" id="tabs">${TABS.map(([k, l]) => `<button class="tab" role="tab" data-tab="${k}" aria-selected="${k === 'now'}">${l}<span class="badge" data-badge="${k}" hidden></span></button>`).join('')}</nav>
  <div class="panel" id="p-now"></div>
  <div class="panel" id="p-schedule" hidden></div>
  <div class="panel" id="p-seasons" hidden></div>
  <div class="panel" id="p-outputs" hidden></div>
  <div class="panel" id="p-pictures" hidden></div>
  <div class="panel" id="p-health" hidden></div>
  <div class="panel" id="p-settings" hidden></div>
  <div class="panel" id="p-setup" hidden></div>
  <div class="savebar" id="savebar" hidden>
    <b id="saveCount"></b><span class="muted" id="saveNote">Not on the controller yet.</span>
    <div class="b"><button class="btn" id="discard">Discard</button><button class="btn pri" id="send">Send to controller</button></div>
  </div>
</div></ha-card>`;

function createStudio(root, api) {
  const $ = id => root.getElementById(id);
  const S = { tab: 'now', data: null, C: null, D: null, baseGen: null, selG: 0, selP: -1, drag: null, sending: false,
    manualDraft: null, manualTimer: null, picEdit: false, confirmReset: '', wifi: { ssid: '', pass: '' }, restore: null,
    skew: 0, rendered: {} };
  const st = () => S.data.state;
  const dirty = () => !!(S.D && S.C && JSON.stringify(S.D) !== JSON.stringify(S.C));
  const nowEpoch = () => Math.floor(Date.now() / 1000) + S.skew;
  const ctlSec = () => { const t = st().time || {}; return ((t.sec || 0) + (nowEpoch() - (t.epoch || nowEpoch()))) % 86400; };
  const usedGroups = c => c.groups.map((_, i) => c.jacks.some((J, j) => [0, 1].some(s => inUse(c, j * 2 + s) && J.ch[s].group === i)));

  function toast(text) {
    const old = root.querySelector('.toast'); if (old) old.remove();
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; root.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  async function run(fn, ok) {
    try { await fn(); if (ok) toast(ok); setTimeout(api.refresh, 300); }
    catch (e) { toast((e && e.message) || String(e)); console.warn(TAG, e); }
  }
  const control = (service, data, ok) => run(() => api.call(service, data), ok);

  /* ---------- header & tabs ---------- */
  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    S.tab = b.dataset.tab;
    root.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', x === b));
    TABS.forEach(([k]) => { $(`p-${k}`).hidden = k !== S.tab; });
    render();
  });
  $('switchCtl').addEventListener('click', () => api.switchCtl());
  $('discard').addEventListener('click', () => { S.D = clone(S.C); S.baseGen = st().cfgGen; S.selP = -1; S.restore = null; render(); });
  $('send').addEventListener('click', send);

  async function send() {
    if (!dirty() || S.sending) return;
    S.sending = true; $('send').textContent = 'Sending…'; $('send').disabled = true;
    try {
      const r = await api.call('save_config', { config: S.D, base_gen: S.baseGen }, true);
      const saved = (r && r.response && r.response.config) || S.D;
      S.C = clone(saved); S.D = clone(saved); S.baseGen = null; S.restore = null;
      toast('Saved. The controller is using it now.');
      setTimeout(api.refresh, 300);
    } catch (e) {
      toast((e && e.message) || 'Could not save');
    } finally {
      S.sending = false; $('send').textContent = 'Send to controller'; render();
    }
  }

  function renderHeader() {
    const s = st(), d = S.data;
    $('dev').textContent = `${d.title} · ${d.host}`;
    $('switchCtl').hidden = !(api.canSwitch() && d.count > 1);
    const pill = $('modePill');
    let txt = 'Following schedule', cls = 'pill';
    if (!d.available) { txt = 'Controller not answering'; cls = 'pill bad'; }
    else if (s.mode !== 'auto' && s.until) {
      const left = s.until - nowEpoch();
      const name = s.mode === 'photo' ? `Picture: ${((S.C.photos || [])[s.photo] || {}).name || ''}` : 'Manual';
      txt = `${name} · ${left > 0 ? dur(left) + ' left' : 'ending'}`; cls = 'pill ovr';
    }
    pill.className = cls; $('modeTxt').textContent = txt;
    const sec = ctlSec();
    $('clock').textContent = `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}`;
    const issues = checks().filter(c => c.sev === 'warn' || c.sev === 'bad');
    const b = root.querySelector('[data-badge="health"]');
    b.hidden = !issues.length; b.textContent = issues.length; b.className = 'badge' + (issues.some(c => c.sev === 'bad') ? ' bad' : '');
    const nd = S.D ? JSON.stringify(S.D) !== JSON.stringify(S.C) : false;
    $('savebar').hidden = !nd;
    if (nd) {
      const n = changeCount();
      $('saveCount').textContent = `${n} change${n === 1 ? '' : 's'}`;
      const moved = S.baseGen != null && st().cfgGen !== S.baseGen;
      $('saveNote').textContent = moved ? 'The controller saved other changes since you started. Discard to load them.' : 'Not on the controller yet.';
    }
  }
  function changeCount() {
    let n = 0;
    const walk = (a, b) => {
      if (Array.isArray(a) && Array.isArray(b) && typeof a[0] !== 'number') {
        for (let i = 0; i < Math.max(a.length, b.length); i++) walk(a[i], b[i]);
      } else if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
        new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => walk(a[k], b[k]));
      } else if (JSON.stringify(a) !== JSON.stringify(b)) n++;
    };
    walk(S.C, S.D); return n;
  }

  /* ---------- chart ---------- */
  function chartSVG(svg, opts) {
    const c = S.D, w = Math.max(280, svg.parentElement.clientWidth || 600), h = opts.h || (w < 520 ? 210 : 260);
    const L = 36, R = 10, T = 12, B = 24, iw = w - L - R, ih = h - T - B;
    const X = m => L + m / 1440 * iw, Y = v => T + ih - v / FULL * ih;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('height', h);
    let g = '';
    for (let v = 0; v <= 1000; v += 250) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${v / 10}%</text>`;
    for (let m = 0; m <= 1440; m += (iw < 420 ? 360 : 180)) g += `<line x1="${X(m)}" x2="${X(m)}" y1="${T}" y2="${T + ih}" stroke="var(--grid)"/><text x="${X(m)}" y="${h - 7}" text-anchor="${m === 1440 ? 'end' : m === 0 ? 'start' : 'middle'}" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${m === 1440 ? '24:00' : hhmm(m)}</text>`;
    const path = (fn) => { let d = ''; for (let m = 0; m <= 1440; m += 5) d += `${m ? 'L' : 'M'}${X(m).toFixed(1)},${Y(fn(m)).toFixed(1)}`; return d; };
    const used = usedGroups(c), acc = acclFactor(c, nowEpoch());
    const show = opts.groups || c.groups.map((_, i) => i).filter(i => used[i] || c.groups.length <= 2);
    show.forEach(i => {
      const G = c.groups[i], col = GCOL[G.color % 12] || GCOL[0], inten = gInt(c, i), sel = opts.sel === i;
      const full = m => Math.trunc(curveAt(G.points, m * 60) * inten / 100);
      const op = opts.sel == null || sel ? 1 : 0.28;
      if (sel || opts.sel == null) g += `<path d="${path(full)}L${X(1440)},${Y(0)}L${X(0)},${Y(0)}Z" fill="${col}" opacity="${sel ? 0.13 : 0.07}"/>`;
      g += `<path d="${path(full)}" fill="none" stroke="${col}" stroke-width="${sel ? 2.4 : 2}" opacity="${op}" stroke-linejoin="round"/>`;
      if (acc < 1000 && (opts.sel == null || sel)) g += `<path d="${path(m => Math.trunc(full(m) * acc / 1000))}" fill="none" stroke="${col}" stroke-width="1.5" stroke-dasharray="4 4" opacity="${op}"/>`;
    });
    const nowM = ctlSec() / 60;
    g += `<line x1="${X(nowM)}" x2="${X(nowM)}" y1="${T}" y2="${T + ih}" stroke="var(--fg)" stroke-dasharray="3 3" opacity=".45"/><text x="${X(nowM) + 4}" y="${T + 10}" font-size="10.5" fill="var(--muted)" font-family="var(--mono)">now</text>`;
    if (opts.live) {
      (st().groups || []).forEach((v, i) => {
        if (!show.includes(i)) return;
        const G = c.groups[i]; if (!G) return;
        g += `<circle cx="${X(nowM)}" cy="${Y(v)}" r="5" fill="#fff" stroke="${GCOL[G.color % 12]}" stroke-width="2.5"><title>${esc(G.name)}: ${pct1(v)} now</title></circle>`;
      });
    }
    if (opts.editAll) {
      let hits = '';
      show.forEach(gi => {
        const G = c.groups[gi], col = GCOL[G.color % 12], inten = gInt(c, gi);
        G.points.forEach((p, k) => {
          const yv = Math.trunc(p[1] * inten / 100), on = S.selT === p[0];
          g += `<circle cx="${X(p[0])}" cy="${Y(yv)}" r="${on ? 7.5 : 6}" fill="${on ? col : '#fff'}" stroke="${col}" stroke-width="2.5" pointer-events="none"/>`;
          hits += `<circle data-g="${gi}" data-pt="${k}" cx="${X(p[0])}" cy="${Y(yv)}" r="14" fill="transparent" style="cursor:grab"><title>${esc(G.name)} ${hhmm(p[0])} · ${pct1(p[1])}</title></circle>`;
        });
      });
      g += hits;
    }
    svg.innerHTML = g;
    return { X, Y, L, T, iw, ih, w, h, inv: (px, py) => ({ m: (px - L) / iw * 1440, v: (T + ih - py) / ih * FULL }) };
  }

  /* ---------- NOW ---------- */
  function renderNow() {
    const p = $('p-now'), s = st(), C = S.C;
    const live = s.groups || [], used = usedGroups(C);
    const accl = s.accl != null ? s.accl : acclFactor(C, nowEpoch());
    const mode = s.mode === 'photo' ? 'photo' : s.mode;
    const lightsUsing = C.jacks.map((J, j) => ({ J, j, sides: [0, 1].filter(sd => inUse(C, j * 2 + sd)) })).filter(x => x.sides.length);
    const bar = (i, label) => {
      const G = C.groups[i], v = live[i] || 0, sch = Math.trunc(Math.trunc(curveAt(G.points, ctlSec()) * gInt(C, i) / 100) * accl / 1000), col = GCOL[G.color % 12];
      return `<div class="cbar"><div class="cbh"><span><i class="sw" style="background:${col}"></i>${esc(label)}</span><b class="num">${pct1(v)}</b></div>
        <div class="track"><div style="width:${v / 10}%;background:${col}"></div></div>
        ${s.mode !== 'auto' ? `<span class="s">Schedule would be ${pct1(sch)}</span>` : ''}</div>`;
    };
    const lightHead = x => `<div class="lh"><b>${esc(jName(x.J, x.j))}</b><span class="faint">Connector ${x.j + 1} · ${esc((FIXTURES[x.J.fixture] || {}).label || '')}${(x.J.count | 0) > 1 ? ` × ${x.J.count}` : ''}</span></div>`;
    const liveHtml = lightsUsing.length ? lightsUsing.map(x => `<div class="lgrp">${lightHead(x)}${x.sides.map(sd => { const g = x.J.ch[sd].group; return C.groups[g] ? bar(g, colorOf(C, x.j * 2 + sd) || C.groups[g].name) : ''; }).join('')}</div>`).join('')
      : C.groups.map((G, i) => bar(i, G.name)).join('') || '<p class="note">No lights set up yet. Use Setup.</p>';
    const md = S.manualDraft || live;
    const slider = (i, label) => { const G = C.groups[i]; return `<div class="sl"><label for="ms${i}"><i class="sw" style="background:${GCOL[G.color % 12]}"></i><span>${esc(label)}</span></label>
      <input type="range" id="ms${i}" title="${esc(G.name)}" data-man="${i}" min="0" max="100" step="1" value="${Math.round((md[i] || 0) / 10)}"><span class="val num" id="mv${i}">${Math.round((md[i] || 0) / 10)}%</span></div>`; };
    const shown = new Set(), multi = lightsUsing.length > 1;
    const manualHtml = lightsUsing.length ? lightsUsing.map(x => {
      const gs = x.sides.map(sd => [x.J.ch[sd].group, colorOf(C, x.j * 2 + sd)]).filter(([g]) => C.groups[g] && !shown.has(g));
      if (!gs.length) return '';
      gs.forEach(([g]) => shown.add(g));
      const others = lightsUsing.filter(y => y !== x && y.sides.some(sd => gs.some(([g]) => g === y.J.ch[sd].group))).map(y => jName(y.J, y.j));
      return `${multi ? `<div class="lh" style="margin-top:10px"><b>${esc([jName(x.J, x.j), ...others].join(' + '))}</b></div>` : ''}${gs.map(([g, col]) => slider(g, col || C.groups[g].name)).join('')}`;
    }).join('') : C.groups.map((G, i) => slider(i, dispName(C, G))).join('');
    const photos = C.photos || [];
    const left = s.until ? s.until - nowEpoch() : 0;
    const ovr = s.mode !== 'auto' ? `<div class="ovr"><span>${s.mode === 'photo' ? `<b>${esc((photos[s.photo] || {}).name || 'Picture')}</b>` : '<b>Manual</b>'} until ${s.until ? new Date(s.until * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '?'}${left > 0 ? ` · ${dur(left)} left` : ''}</span><button class="btn pri sm" data-act="resume">Resume schedule</button></div>` : '';
    const a = C.accl || {};
    const acclLeft = a.on && a.days ? Math.max(0, a.start + a.days * 86400 - nowEpoch()) : 0;
    const kpis = `<div class="kpis"><span class="kpi"><small>Master dimmer</small><b class="num">${C.intensity}%</b></span>
      <span class="kpi"><small>Acclimation</small><b class="num">${a.on ? pct1(accl) : 'Off'}</b>${a.on && acclLeft ? `<small>full in ${Math.ceil(acclLeft / 86400)} d</small>` : ''}</span></div>`;
    p.innerHTML = `<div class="nowgrid">
      <section class="box nlive"><div class="hd"><h2>Right now</h2></div><div class="glv">${liveHtml}</div>${kpis}</section>
      <section class="box nchart"><div class="hd"><h2>Today's schedule</h2><div class="r muted" style="font-size:12.5px">${dirty() ? 'Showing your unsent changes' : ''}</div></div>
        <div class="chartwrap"><svg class="chart view" id="nowChart" role="img" aria-label="Today's light curves"></svg></div>
        <div class="legend">${C.groups.map((G, i) => used[i] || C.groups.length <= 2 ? `<span><i style="border-color:${GCOL[G.color % 12]}"></i>${esc(G.name)}</span>` : '').join('')}
          ${accl < 1000 ? '<span><i class="d" style="border-color:var(--muted)"></i>today, with acclimation</span>' : ''}<span>○ now</span></div></section>
      <section class="box nctl"><div class="hd"><h2>Control</h2><div class="r"><div class="seg" role="group" aria-label="Mode">
          <button data-mode="auto" class="${mode === 'auto' ? 'on' : ''}">Schedule</button><button data-mode="manual" class="${mode === 'manual' ? 'on' : ''}">Manual</button><button data-mode="photo" class="${mode === 'photo' ? 'on' : ''}">Picture</button></div></div></div>
        ${ovr || `<p class="note" style="margin:0 0 2px">Move a slider to take over for ${S.data.manual_minutes > 30 ? '1 hour' : '30 minutes'}.</p>`}
        ${manualHtml}
        <div class="chips">Hold <button class="chip${S.data.manual_minutes <= 30 ? ' on' : ''}" data-hold="30">30 min</button><button class="chip${S.data.manual_minutes > 30 ? ' on' : ''}" data-hold="60">1 hour</button></div>
        <div class="picrowc"><span class="muted">Pictures</span>${photos.map((P, i) => `<button class="chip${s.mode === 'photo' && s.photo === i ? ' on' : ''}" data-photo="${i}" title="${esc(P.lvl.map((v, g) => C.groups[g] ? `${C.groups[g].name} ${pct(v)}` : '').filter(Boolean).join(' · '))}">${esc(P.name)}</button>`).join('') || '<span class="faint">none yet</span>'}<button class="linkbtn" data-goto="pictures">Edit</button></div>
      </section></div>`;
    const wide = p.clientWidth > 860, box = p.querySelector('.nchart');
    let h;
    if (wide) { const lh = p.querySelector('.nlive').offsetHeight + p.querySelector('.nctl').offsetHeight + 14; h = Math.max(260, lh - box.querySelector('.hd').offsetHeight - box.querySelector('.legend').offsetHeight - 62); }
    chartSVG($('nowChart'), { live: true, h });
  }
  const shortName = n => String(n).replace(/^.*?:\s*/, '');
  const dispName = (c, G) => { const pre = s => (String(s).match(/^(.*?:)\s*/) || [])[1]; const p0 = pre(c.groups[0].name); return p0 && c.groups.every(g => pre(g.name) === p0) ? shortName(G.name) : G.name; };

  /* ---------- SCHEDULE ---------- */
  function renderSchedule() {
    const p = $('p-schedule'), c = S.D, used = usedGroups(c), a = c.accl || {};
    const gs = c.groups.map((_, i) => i);
    const times = [...new Set(c.groups.flatMap(G => G.points.map(q => q[0])))].sort((x, y) => x - y);
    const head = `<tr><th></th><th>Time</th>${gs.map(g => `<th><span class="st"><i style="background:${GCOL[c.groups[g].color % 12]}"></i>${esc(c.groups[g].name)} %</span></th>`).join('')}<th></th></tr>`;
    const rows = times.map((t, r) => `<tr class="${S.selT === t ? 'sel' : ''}"><td class="faint num" style="width:24px">${r + 1}</td>
      <td><input type="time" step="60" value="${hhmm(t)}" data-rt="${t}" aria-label="Row ${r + 1} time"></td>
      ${gs.map(g => { const G = c.groups[g], pt = G.points.find(q => q[0] === t), v = pt ? pt[1] : curveAt(G.points, t * 60);
        return `<td><input type="number" min="0" max="100" step="0.1" value="${v / 10}" data-rv="${t}" data-g="${g}" class="${pt ? '' : 'interp'}" aria-label="${esc(G.name)} at ${hhmm(t)}" ${pt ? '' : `title="${esc(G.name)} has no point here (this is where its curve passes). Type a value to add one."`}></td>`; }).join('')}
      <td style="width:28px"><button class="x" data-rdel="${t}" title="Remove this time">×</button></td></tr>`).join('');
    const wide = p.clientWidth > 860;
    S.edH = wide ? 300 : undefined;
    p.innerHTML = `
      ${(S.data.seasonal || {}).enabled ? '<div class="warnbox">Seasons is on, so these are today\'s curves. Changes you send are kept as longest-day values, and tonight Home Assistant fits them to the season again.</div>' : ''}
      ${!c.expert ? '<div class="warnbox">The controller\'s own page is in <b>Guided</b> mode. Saving from that page rebuilds curves from its presets. Turn on Expert under Settings to keep curves made here and to add or remove schedules.</div>' : ''}
      ${(() => { const w = schedChecks().filter(x => x.sev !== 'ok'); return w.length ? `<ul class="chks">${w.map(chkHtml).join('')}</ul>` : ''; })()}
      ${c.groups.length ? `<div class="schgrid">
        <section class="box"><div class="hd"><h2>Points</h2><div class="r"><button class="btn sm" data-pt-add ${c.groups.every(G => G.points.length >= MAX_POINTS) ? 'disabled' : ''}>+ Time</button></div></div>
          <div style="overflow-x:auto"><table class="ptable"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
          <p class="note">Each row is a time. Grey numbers are where a curve passes without a point there; typing one adds a point. Levels are before the master dimmer and acclimation, as the controller stores them.</p></section>
        <div class="panel">
          <section class="box">
          <div class="hd"><h2>Schedule</h2><div class="legend" style="margin:0">${gs.map(g => `<span><i style="border-color:${GCOL[c.groups[g].color % 12]}"></i>${esc(c.groups[g].name)}</span>`).join('')}${acclFactor(c, nowEpoch()) < 1000 ? '<span><i class="d" style="border-color:var(--muted)"></i>today, with acclimation</span>' : ''}</div>
            <div class="r muted" style="font-size:12.5px">× master dimmer ${c.intensity}%</div></div>
          <div class="chartwrap"><svg class="chart" id="edChart" role="img" aria-label="Schedule editor"></svg></div>
          <p class="note">Drag any point to move it. Tap an empty spot to add a point to the nearest curve. Times snap to 5 minutes; the curves run through midnight from the last point to the first.</p>
        </section>
          <section class="box lvlbox">
            <div class="lvl"><h2>Master dimmer</h2><input type="range" min="10" max="100" step="1" value="${c.intensity}" data-int aria-label="Master dimmer"><span class="num lv" id="intVal">${c.intensity}%</span></div>
            <p class="note">Scales every schedule. Only you change it; nothing adjusts it automatically.</p>
            <div class="lvl acl"><h2>Acclimation</h2><button class="tgl" role="switch" aria-checked="${!!a.on}" data-accl-on><span class="k"></span>${a.on ? 'On' : 'Off'}</button>${a.on ? `<span class="num lv">${pct1(acclFactor(c, nowEpoch()))}</span>` : ''}</div>
            ${a.on ? `<div class="aclrow">
              <label class="f"><span>Start at %</span><input type="number" min="10" max="100" value="${a.startPct ?? 75}" data-accl="startPct"></label>
              <label class="f"><span>Over days</span><input type="number" min="1" max="120" value="${a.days ?? 30}" data-accl="days"></label>
              <label class="f"><span>From</span><input type="date" value="${a.start ? new Date(a.start * 1000).toISOString().slice(0, 10) : ''}" data-accl="start"></label>
              <button class="btn sm" data-accl-restart>Restart today</button>
            </div>
            <div class="prog"><div style="width:${(acclFactor(c, nowEpoch()) - a.startPct * 10) / Math.max(1, 1000 - a.startPct * 10) * 100}%"></div></div>
            <p class="note">Ramps new lights up on its own, separate from the master dimmer.${a.start ? ` Full strength ${fmtDate(a.start + a.days * 86400, false)}.` : ''}</p>` : '<p class="note">Off. Turn on to ramp new lights or corals up over several days.</p>'}
          </section>
        </div>
      </div>` : `<div class="box">No schedules yet. Use Setup to create them.${c.expert ? ' <button class="btn sm" data-g-add>+ Schedule</button>' : ''}</div>`}`;
    if (c.groups.length) bindEditor();
  }

  function bindEditor() {
    const svg = $('edChart'); if (!svg) return;
    const all = () => S.D.groups.map((_, i) => i);
    const draw = () => chartSVG(svg, { editAll: true, groups: all(), h: S.edH });
    let geo = draw();
    const toLocal = e => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) * geo.w / r.width, y: (e.clientY - r.top) * geo.h / r.height }; };
    const levelFor = (g, v) => clamp(Math.round(v * 100 / gInt(S.D, g) / 10) * 10, 0, FULL);
    svg.addEventListener('pointerdown', e => {
      const pt = e.target.closest('[data-pt]');
      const pos = toLocal(e), at = geo.inv(pos.x, pos.y);
      if (pt) {
        const g = +pt.dataset.g, k = +pt.dataset.pt;
        S.drag = { g, k, id: e.pointerId }; S.selT = S.D.groups[g].points[k][0];
        svg.setPointerCapture(e.pointerId); e.preventDefault();
      } else {
        if (at.m < 0 || at.m > 1440 || at.v < -20 || at.v > FULL + 20) return;
        const m = clamp(Math.round(at.m / 5) * 5, 0, 1435);
        let best = -1, bd = 1e9; // nearest curve at this time
        S.D.groups.forEach((G, gi) => { const d = Math.abs(Math.trunc(curveAt(G.points, m * 60) * gInt(S.D, gi) / 100) - at.v); if (d < bd) { bd = d; best = gi; } });
        if (best < 0) return;
        const G = S.D.groups[best];
        if (G.points.length >= MAX_POINTS) { toast(`${G.name} already has ${MAX_POINTS} points`); return; }
        if (G.points.some(q => q[0] === m)) return;
        G.points.push([m, levelFor(best, at.v)]); G.points.sort((x, y) => x[0] - y[0]);
        const k = G.points.findIndex(q => q[0] === m);
        S.drag = { g: best, k, id: e.pointerId }; S.selT = m;
        svg.setPointerCapture(e.pointerId); e.preventDefault();
      }
      geo = draw();
    });
    svg.addEventListener('pointermove', e => {
      if (!S.drag || S.drag.id !== e.pointerId) return;
      const pos = toLocal(e), at = geo.inv(pos.x, pos.y), G = S.D.groups[S.drag.g], k = S.drag.k;
      const lo = k > 0 ? G.points[k - 1][0] + 1 : 0, hi = k < G.points.length - 1 ? G.points[k + 1][0] - 1 : 1439;
      const m = clamp(Math.round(at.m / 5) * 5, lo, hi);
      G.points[k] = [m, levelFor(S.drag.g, at.v)]; S.selT = m;
      geo = draw(); renderHeader();
    });
    const end = e => { if (S.drag && S.drag.id === e.pointerId) { S.drag = null; render(); } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }

  /* ---------- checks ---------- */
  const chkHtml = c => `<li class="chk ${c.sev}"><i class="sev"></i><div class="c"><b>${c.title}</b><span>${c.text}</span></div></li>`;
  function schedChecks() {
    const c = S.D, out = [], used = usedGroups(c);
    c.groups.forEach((G, i) => {
      if (!used[i]) return;
      const sd = dayStats(G.points), pts = G.points;
      if (!pts.length) { out.push({ sev: 'warn', title: `${esc(G.name)} has no points`, text: 'Its lights stay off.' }); return; }
      const oo = onOff(pts), first = pts[0], last = pts[pts.length - 1];
      if (oo.dark < 60) {
        const nz = pts.every(p => p[1] > 0);
        out.push({ sev: 'warn', title: `${esc(G.name)} ${oo.dark ? `is dark only ${hm(oo.dark)} a day` : 'never goes dark'}`, text: nz ? 'Every point is above 0%, so the lights stay on all night.' :
          last[1] === 0 && first[1] > 0 ? `The curve runs from the last point (${hhmm(last[0])}, 0%) through midnight up to the first (${hhmm(first[0])}, ${pct(first[1])}), so it climbs all night. Add a 0% point just before ${hhmm(first[0])} to keep the night dark.`
            : 'The curve is above 0% almost all day.' });
      } else if (sd.on > 14 * 60) {
        out.push({ sev: 'warn', title: `${esc(G.name)} is on ${hm(sd.on)} a day`, text: 'That\'s long for a reef. Most keepers run about 8–10 hours of main light plus short ramps.' });
      }
    });
    if (c.floor > 0) {
      const low = c.groups.some((G, i) => used[i] && G.points.some(p => p[1] > 0 && Math.trunc(p[1] * gInt(c, i) / 100) < c.floor * 10));
      if (low) out.push({ sev: 'info', title: 'Some points are below the lowest dim level', text: `Anything between 0 and ${c.floor}% runs at ${c.floor}% (Settings › Light behavior).` });
    }
    const a = c.accl || {};
    if (a.on && a.start && a.start + a.days * 86400 < nowEpoch()) out.push({ sev: 'info', title: 'Acclimation has finished', text: 'The lights are at the full schedule. You can turn acclimation off.' });
    return out;
  }
  function checks() {
    const s = st(), C = S.C, out = [], t = s.time || {}, sys = s.sys || {};
    if (!S.data.available) out.push({ sev: 'bad', title: 'Controller not answering', text: `Home Assistant can't reach ${esc(S.data.host)}. Showing the last values it sent.` });
    if (!t.valid) out.push({ sev: 'bad', title: 'Clock not set', text: 'Schedules need the right time. Use Set clock from Home Assistant under Settings.' });
    else out.push({ sev: 'ok', title: 'Clock is right', text: `Set from ${t.source === 'internet' ? 'the internet' : esc(t.source)}${t.lastSync ? ' ' + ago(nowEpoch() - t.lastSync) : ''}.${t.rtcOk ? ' The battery clock keeps time through power cuts.' : ''}` });
    if (t.battWarn || t.rtcOk === false) out.push({ sev: 'warn', title: 'Battery clock', text: 'The battery clock lost time. Replace the coin cell so schedules survive power cuts.' });
    const hz = S.data.timezones || {}, tz = C.tz, want = IANA_TZ[S.data.ha_tz];
    if (want && want !== tz) out.push({ sev: 'warn', title: `Time zone is ${esc(hz[tz] || tz)}`, text: `Home Assistant is on ${esc(S.data.ha_tz)} (${esc(hz[want])}), so the schedule runs ${esc(hz[tz] || tz)} hours. Fix it under Settings › Clock.` });
    else out.push({ sev: 'ok', title: `Time zone: ${esc(hz[tz] || tz)}`, text: want ? 'Matches Home Assistant.' : 'Schedules run on the controller\'s time zone.' });
    if (sys.dacOk === false || sys.adcOk === false) out.push({ sev: 'bad', title: 'Dimming hardware', text: 'A hardware check found a chip not responding.' });
    if (sys.outageEnd && sys.outageStart) out.push({ sev: 'info', title: 'Last power cut', text: `Power was off for about ${dur(sys.outageEnd - sys.outageStart)}, ending ${fmtDate(sys.outageEnd)}. The lights resumed on schedule.` });
    schedChecks().forEach(c => out.push(c));
    const a = C.accl || {};
    if (a.on) { const f = s.accl != null ? s.accl : acclFactor(C, nowEpoch()); if (f < 1000) out.push({ sev: 'info', title: 'Acclimation in progress', text: `Lights are at ${pct1(f)} of the schedule. Full strength in ${Math.max(1, Math.ceil((a.start + a.days * 86400 - nowEpoch()) / 86400))} days.` }); }
    const cl = s.cloud || {};
    if (cl.configured && !cl.ok) out.push({ sev: 'info', title: 'Quanta Cloud not connected', text: esc(cl.err || 'The controller is not reaching the Quanta website. Local control still works.') });
    return out;
  }

  /* ---------- OUTPUTS ---------- */
  function renderOutputs() {
    const p = $('p-outputs'), c = S.D, s = st();
    p.innerHTML = `<p class="note" style="margin:0">Each light plugs into one of the controller's four connectors. Two-colour lights (Altair) have a Blue and a White channel; each colour follows a schedule. Lights daisy-chained on one connector dim together.</p>
      <div class="outs">${c.jacks.map((J, j) => J.fixture !== 'none' ? outCard(J, j, c, s) : '').join('')}
      ${c.jacks.some(J => J.fixture === 'none') ? `<section class="box"><div class="hd"><h2>Empty connectors</h2></div><div class="empties">${c.jacks.map((J, j) => J.fixture === 'none' ? `<div class="empty"><b>Connector ${j + 1}</b><select class="inp" data-j="${j}" data-k="fixture" aria-label="What's plugged into connector ${j + 1}">${Object.entries(FIXTURES).map(([k, f]) => `<option value="${k}"${k === J.fixture ? ' selected' : ''}>${f.label}</option>`).join('')}</select></div>` : '').join('')}</div></section>` : ''}</div>`;
  }
  function outCard(J, j, c, s) {
    const F = FIXTURES[J.fixture] || FIXTURES.none;
    const sides = J.fixture === 'none' ? [] : J.fixture === 'other' ? [0, 1] : F.sides === 2 ? [0, 1] : [0];
    const gopts = (sel) => `<option value="-1"${sel < 0 ? ' selected' : ''}>Off</option>${c.groups.map((G, i) => `<option value="${i}"${sel === i ? ' selected' : ''}>${esc(G.name)}</option>`).join('')}`;
    const sideHtml = sides.map(sd => {
      const k = J.ch[sd];
      const nm = F.names ? F.names[sd] : J.fixture === 'other' ? `Channel ${sd + 1}` : F.label;
      return `<div class="side"><div class="ttl">${esc(nm)}</div>
        <label class="f"><span>Uses schedule</span><select data-j="${j}" data-s="${sd}" data-k="group">${gopts(k.group)}</select></label>
        <label class="f"><span>Max %</span><input type="number" min="0" max="100" value="${k.trim}" data-j="${j}" data-s="${sd}" data-k="trim"></label>
        <label class="f"><span>Calibration %</span><input type="number" min="80" max="120" value="${k.cal}" data-j="${j}" data-s="${sd}" data-k="cal"></label>
      </div>`;
    }).join('');
    return `<section class="box out"><div class="hd"><b>Connector ${j + 1}</b><div class="r">${J.fixture !== 'none' ? `<button class="btn sm" data-ident="${j}">Flash this light</button>` : ''}</div></div>
      <div class="row">
        <label class="f"><span>Name</span><input value="${esc(jName(J, j))}" maxlength="32" data-j="${j}" data-k="name"></label>
        <label class="f"><span>What's plugged in</span><select data-j="${j}" data-k="fixture">${Object.entries(FIXTURES).map(([k, f]) => `<option value="${k}"${k === J.fixture ? ' selected' : ''}>${f.label}</option>`).join('')}</select></label>
      </div>
      ${J.fixture !== 'none' ? `<div class="row" style="margin-top:10px">
        <div class="f" style="flex:0 0 auto"><span>Lights on this connector</span><div class="cnt"><button data-cnt="${j}" data-d="-1" aria-label="Fewer">−</button><span>${J.count}</span><button data-cnt="${j}" data-d="1" aria-label="More">+</button></div></div>
        ${F.helix ? `<label class="f"><span>Helix length</span><select data-j="${j}" data-k="len">${HELIX_W.map((w, i) => `<option value="${i}"${(J.len | 0) === i ? ' selected' : ''}>Size ${i + 1}</option>`).join('')}</select></label>` : ''}
      </div>` : '<p class="note">Not in use.</p>'}
      ${sideHtml}
      ${sides.length ? '<p class="note">Max % caps this colour. Calibration % trims the dimming signal so two lights of the same model match.</p>' : ''}</section>`;
  }

  /* ---------- PICTURES ---------- */
  function renderPictures() {
    const p = $('p-pictures'), c = S.D, s = st(), photos = c.photos || [];
    p.innerHTML = `<section class="box"><div class="hd"><h2>Picture presets</h2><div class="r">
        <button class="btn sm" data-pic-cur ${photos.length >= MAX_PHOTOS ? 'disabled' : ''}>Save current levels</button>
        <button class="btn sm" data-pic-add ${photos.length >= MAX_PHOTOS ? 'disabled' : ''}>+ New picture</button></div></div>
      <p class="note" style="margin-top:0">Sets the lights for photos for 30 minutes or 1 hour, then goes back to the schedule by itself. Up to ${MAX_PHOTOS}.</p></section>
      <div class="picedit">${photos.map((P, i) => `<div class="picrow"><div class="hd">
          <input class="inp" style="max-width:240px;font-weight:600" value="${esc(P.name)}" maxlength="24" data-pic="${i}" data-k="name" aria-label="Picture name">
          <div class="seg"><button data-pic="${i}" data-min="30" class="${P.minutes > 30 ? '' : 'on'}">30 min</button><button data-pic="${i}" data-min="60" class="${P.minutes > 30 ? 'on' : ''}">1 hour</button></div>
          <div class="r"><button class="btn sm pri" data-photo="${i}" ${dirty() ? 'title="Runs the version on the controller"' : ''}>${s.mode === 'photo' && s.photo === i ? 'Running' : 'Run'}</button><button class="x" data-pic-del="${i}" title="Delete">×</button></div></div>
          ${c.groups.map((G, g) => `<div class="sl"><label title="${esc(G.name)}"><i class="sw" style="background:${GCOL[G.color % 12]}"></i><span>${esc(dispName(c, G))}</span></label>
            <input type="range" min="0" max="100" value="${Math.round((P.lvl[g] || 0) / 10)}" data-pic="${i}" data-g="${g}"><span class="val num">${Math.round((P.lvl[g] || 0) / 10)}%</span></div>`).join('')}
        </div>`).join('') || '<div class="box muted">No pictures yet.</div>'}</div>`;
  }

  /* ---------- HEALTH ---------- */
  function renderHealth() {
    const p = $('p-health'), s = st(), sys = s.sys || {}, t = s.time || {}, C = S.C, d = S.data;
    const cl = s.cloud || {};
    const sd = C.groups.map((G, i) => ({ G, i, st: d.day[i] || dayStats(G.points) }));
    p.innerHTML = `
      <div class="masonry">
        <section class="box"><div class="hd"><h2>Health check</h2></div><ul class="chks">${checks().map(chkHtml).join('')}</ul></section>
          <section class="box"><div class="hd"><h2>Schedule</h2></div><table class="t"><thead><tr><th>Schedule</th><th class="r">Lights on</th><th class="r">Peak</th><th class="r">Full-power h</th></tr></thead><tbody>
            ${sd.map(({ G, st: x }) => `<tr><td><span class="st"><i style="background:${GCOL[G.color % 12]}"></i>${esc(G.name)}</span></td><td class="r num">${x.on_minutes != null ? hm(x.on_minutes) : hm(x.on)}</td><td class="r num">${pct(x.peak)}</td><td class="r num">${(x.full_power_hours ?? x.full).toFixed(1)}</td></tr>`).join('')}
          </tbody></table><p class="note">From the schedule saved on the controller, before the master dimmer and acclimation, as the controller's Stats page counts it.</p></section>
          <section class="box"><div class="hd"><h2>Controller</h2></div><dl class="kv">
            <dt>Time</dt><dd>${$('clock').textContent} (${esc(t.source || '?')})</dd>
            <dt>Internet time</dt><dd>${t.lastNtp ? 'Last synced ' + ago(nowEpoch() - t.lastNtp) : 'Not yet'}</dd>
            <dt>Battery clock</dt><dd>${t.rtcOk === false || t.battWarn ? 'Check battery' : 'OK'}${t.rtcDiff ? ` (${t.rtcDiff > 0 ? '+' : ''}${t.rtcDiff} s)` : ''}</dd>
            <dt>Running for</dt><dd>${dur(sys.uptime || 0)}</dd>
            <dt>Online for</dt><dd>${dur(sys.online || 0)}</dd>
            <dt>Last start</dt><dd>${esc(RESETS[sys.reset] || String(sys.reset || '').replace(/_/g, ' '))}</dd>
            <dt>Starts total</dt><dd>${sys.boots ?? '—'}</dd>
            <dt>Wi-Fi</dt><dd>${esc(sys.ssid || '—')} · ${sys.rssi ?? '—'} dBm</dd>
            <dt>Address</dt><dd>${esc(sys.ip || '')} · ${esc(sys.mdns || '')}.local</dd>
            <dt>Quanta Cloud</dt><dd>${cl.configured ? (cl.ok ? `Connected (${esc(cl.id)})` : 'Not connected') : 'Not set up'}</dd>
            <dt>Box temperature</dt><dd>${sys.tempC != null ? (+sys.tempC).toFixed(1) + ' °C' : '—'}</dd>
            <dt>Firmware</dt><dd>${esc(s.fw)}</dd>
            <dt>Free memory</dt><dd>${Math.round((sys.heap || 0) / 1024)} KB</dd>
            <dt>Settings generation</dt><dd>${s.cfgGen}</dd>
          </dl></section>
        <section class="box"><div class="hd"><h2>Recent events</h2></div><ul class="log">${(d.events || []).slice(0, 40).map(e => `<li><span class="muted num">${e.t ? fmtDate(e.t) : '—'}</span><span>${esc(e.text)}</span></li>`).join('') || '<li>No events.</li>'}</ul></section>
      </div>`;
  }

  /* ---------- SETTINGS ---------- */
  function renderSettings() {
    const p = $('p-settings'), c = S.D, s = st(), sys = s.sys || {}, o = s.ota || {}, tzs = S.data.timezones || {};
    const tzOpts = Object.entries(tzs).map(([k, l]) => `<option value="${esc(k)}"${k === c.tz ? ' selected' : ''}>${esc(l)}</option>`).join('') + (tzs[c.tz] ? '' : `<option value="${esc(c.tz)}" selected>${esc(c.tz)}</option>`);
    const haTz = S.data.ha_tz || Intl.DateTimeFormat().resolvedOptions().timeZone, want = IANA_TZ[haTz];
    const fwState = o.busy ? `${esc(o.phase || 'Updating')} ${o.percent || 0}%` : o.result === 'available' ? `Version ${esc(o.latest)} is available.` : o.result === 'up_to_date' ? 'Up to date.' : o.message ? esc(o.message) : o.checkedAt ? `Checked ${ago(nowEpoch() - o.checkedAt)}.` : 'Not checked yet.';
    p.innerHTML = `<div class="masonry">
        <section class="box"><div class="hd"><h2>Clock</h2></div>
          <p class="note" style="margin-top:0">It's <b class="num">${$('clock').textContent}</b> on the controller (${esc(tzs[c.tz] || c.tz)}). Home Assistant is on ${esc(haTz)}.</p>
          ${want && want !== c.tz ? `<div class="warnbox" style="margin-top:10px">The controller's time zone doesn't match Home Assistant's. <button class="btn sm" data-tz-fix="${esc(want)}">Use ${esc(tzs[want])}</button></div>` : ''}
          <div class="row" style="margin-top:10px"><label class="f"><span>Time zone</span><select data-cfg="tz">${tzOpts}</select></label>
            <button class="btn" data-act="sync_clock">Set clock from Home Assistant</button></div></section>
        <section class="box"><div class="hd"><h2>Light behavior</h2></div>
          ${rangeRow('Soft start after a power cut', 'rampSec', 0, 600, 10, v => `${v} s`)}
          ${rangeRow('Fade when changing modes', 'fadeSec', 0, 30, 1, v => `${v} s`)}
          ${rangeRow('Lowest dim level', 'floor', 0, 40, 1, v => `${v}%`)}
          <p class="note">Some drivers flicker when dimmed very low. Anything between 0 and the lowest dim level is raised to it; 0% is still off.</p></section>
        <section class="box"><div class="hd"><h2>Interface on the controller's page</h2><div class="r"><div class="seg"><button data-expert="0" class="${c.expert ? '' : 'on'}">Guided</button><button data-expert="1" class="${c.expert ? 'on' : ''}">Expert</button></div></div></div>
          <p class="note" style="margin-top:0">Expert: shape every curve point by point, put any light on any connector, name your own schedules and set limits and calibration. Guided rebuilds curves from tank type, spectrum and presets.</p></section>
        <section class="box"><div class="hd"><h2>Firmware</h2><div class="r num">${esc(o.running || s.fw)}</div></div>
          <p class="note" style="margin-top:0">${fwState}${o.notes && o.result === 'available' ? ` ${esc(o.notes)}` : ''}</p>
          ${o.busy ? `<div class="prog"><div style="width:${o.percent || 0}%"></div></div>` : ''}
          <label class="f" style="margin-top:10px"><span>Update server (the quanta folder)</span><input value="${esc(o.url || '')}" data-ota-url></label>
          <div class="row" style="margin-top:10px;align-items:center"><button class="tgl" role="switch" aria-checked="${!!o.auto}" data-ota-auto><span class="k"></span>Install updates automatically</button><span class="spacer"></span>
            <button class="btn" data-ota="check" ${o.busy ? 'disabled' : ''}>Check for update</button>
            ${o.result === 'available' ? `<button class="btn pri" data-ota="install" ${o.busy ? 'disabled' : ''}>Install ${esc(o.latest)}</button>` : ''}</div>
          <p class="note">Lights keep running during an update. If a new version doesn't start cleanly, the controller goes back to the previous one by itself. To install a .bin file, use the <a href="http://${esc(S.data.host)}/" target="_blank" rel="noopener">controller's own page</a>.</p></section>
        <section class="box"><div class="hd"><h2>Backup</h2></div>
          <div class="row"><button class="btn" data-backup>Download settings</button><label class="btn">Restore from file<input type="file" accept=".json,application/json" data-restore hidden></label></div>
          ${S.restore ? `<div class="warnbox" style="margin-top:10px">Loaded <b>${esc(S.restore)}</b>. Review the tabs, then Send to controller, or Discard.</div>` : ''}
          <p class="note">Keeps schedules, lights and pictures. Restore shows the changes first; nothing is used until you send.</p></section>
        <section class="box"><div class="hd"><h2>Wi-Fi</h2></div>
          <p class="note" style="margin-top:0">Connected to <b>${esc(sys.ssid || '?')}</b> (${sys.rssi ?? '?'} dBm). Open <a href="http://${esc(sys.mdns || S.data.host)}.local/" target="_blank" rel="noopener">${esc(sys.mdns || '')}.local</a> or ${esc(sys.ip || '')}.</p>
          <div class="row" style="margin-top:10px"><label class="f"><span>Network name</span><input data-wifi="ssid" value="${esc(S.wifi.ssid)}" autocomplete="off"></label>
            <label class="f"><span>Password</span><input type="password" data-wifi="pass" value="${esc(S.wifi.pass)}" autocomplete="new-password"></label>
            <button class="btn" data-wifi-join ${S.wifi.ssid ? '' : 'disabled'}>Join network</button></div>
          <p class="note">The controller restarts to join. The lights stay as they are during the restart. If it can't join, Home Assistant loses it until it is back on your network${sys.apName ? ` (its setup hotspot is named ${esc(sys.apName)})` : ''}.</p></section>
        <section class="box"><div class="hd"><h2>Reset</h2></div>
          <p class="note" style="margin-top:0">Erases schedules, lights and pictures on the controller. Download a backup first. Type ERASE to confirm.</p>
          <div class="row" style="margin-top:10px"><label class="f"><span>Confirm</span><input data-reset value="${esc(S.confirmReset)}" placeholder="ERASE" autocomplete="off"></label>
            <button class="btn danger" data-reset-go ${S.confirmReset === 'ERASE' ? '' : 'disabled'}>Erase all settings</button></div></section>
      </div>`;
  }
  function rangeRow(label, key, min, max, step, fmt) {
    return `<div class="sl"><label><span>${label}</span></label><input type="range" min="${min}" max="${max}" step="${step}" value="${S.D[key]}" data-cfg="${key}" data-fmt="${key}"><span class="val num" data-out="${key}">${fmt(S.D[key])}</span></div>`;
  }

  /* ---------- SEASONS ---------- */
  const seaDirty = () => !!S.sea && JSON.stringify(S.sea) !== S.seaOrig;
  function seaLoad() {
    const v = S.data.seasonal || {};
    S.sea = { table: (v.table || DEFAULT_TABLE).map(r => [r[0], +r[1], +r[2]]), midday: v.midday || '15:50', modes: { ...(v.modes || {}) } };
    S.seaOrig = JSON.stringify(S.sea);
  }
  function seaBase() {
    const v = S.data.seasonal || {};
    return v.enabled && v.base ? v.base : S.C.groups.map(G => ({ name: G.name, points: G.points }));
  }
  function renderSeasons() {
    const p = $('p-seasons'), v = S.data.seasonal || {}, on = !!v.enabled;
    if (!S.sea || !S.seaOrig) seaLoad();
    else if (!seaDirty()) { const o = JSON.parse(S.seaOrig); if (JSON.stringify(v.table || DEFAULT_TABLE) !== JSON.stringify(o.table) || (v.midday || '15:50') !== o.midday || JSON.stringify(v.modes || {}) !== JSON.stringify(o.modes)) seaLoad(); }
    const ty = todayDoy(), [br, du] = sFactors(S.sea.table, ty), mid = toMin(S.sea.midday), dirty = seaDirty();
    const base = seaBase(), C = S.C, used = usedGroups(C);
    const gcol = name => { const G = C.groups.find(g => g.name === name); return G ? GCOL[G.color % 12] : 'var(--muted)'; };
    const modeOf = name => S.sea.modes[name] || 'both';
    const today = base.map(b => ({ name: b.name, points: sTransform(b.points, modeOf(b.name), mid, br, du) }));
    const n = new Date(), dateTxt = `${MON[n.getMonth()]} ${n.getDate()}`, ask = S.confirm, last = v.last;
    const span = pts => { const o = onOff(pts); return o.up != null && o.dark >= 60 ? `${hhmm(o.up)}–${hhmm(o.down)}` : o.up != null ? 'all night' : 'off'; };
    const main = today.find(t => used[C.groups.findIndex(g => g.name === t.name)]) || today[0];
    const status = on ? `Home Assistant rewrites the controller's schedule at 12:05 AM each day.${last ? ` Last update ${mdLabel(last.date.slice(5))}: ${last.changed} schedule${last.changed === 1 ? '' : 's'} changed.` : ''}`
      : 'Off. The controller runs its schedule the same every day.';
    const baseTxt = on && v.base_saved ? ` Longest-day schedule saved ${new Date(v.base_saved).toLocaleDateString()}. Schedule edits made while Seasons is on are kept as longest-day values.` : on ? '' : ' Turning on saves the current schedule as the longest, brightest day.';
    const rs = S.sea.table.map((r, i) => [r, i]).sort((a, b) => doy(a[0][0]) - doy(b[0][0]));
    const cur = rs.filter(([r]) => doy(r[0]) <= ty).pop() || rs[rs.length - 1];
    const row = ([r, i]) => `<div class="trow${cur && cur[1] === i ? ' cur' : ''}"><span>${mdLabel(r[0])}</span><input type="number" min="1" max="100" data-tb="${i}:1" value="${r[1]}" aria-label="${mdLabel(r[0])} intensity"><input type="number" min="10" max="100" data-tb="${i}:2" value="${r[2]}" aria-label="${mdLabel(r[0])} duration"></div>`;
    const hd = '<div class="trow hd"><span>Date</span><span>Intensity</span><span>Duration</span></div>', per = Math.ceil(rs.length / 4);
    const ds = S.sea.table.map(r => r[0]), curJ = JSON.stringify(S.sea.table.map(r => [r[0], +r[1], +r[2]]));
    const reefSel = REEFS.map(r => r[0]).find(k => JSON.stringify(reefTable(k, ds).map(r => [r[0], +r[1], +r[2]])) === curJ) || '';
    p.innerHTML = `
      <section class="box"><div class="hd"><h2>Seasonal lighting</h2><span class="st ${on ? 'ok' : 'idle'}"><i></i>${on ? 'On' : 'Off'}</span>
        <div class="r">${dirty ? '<button class="btn" data-sea="discard">Discard</button><button class="btn pri" data-sea="save">Save seasonal settings</button>' : ''}
        ${on ? '<button class="btn" data-sea="apply">Apply now</button><button class="btn" data-sea="rebase">Use current schedule as longest day</button><button class="btn danger" data-sea="off">Turn off</button>' : '<button class="btn pri" data-sea="on">Turn on</button>'}</div></div>
        <p class="note" style="margin-top:0">${status}${baseTxt}</p>
        <div class="g4" style="margin-top:12px">
          <div class="stat"><div class="v num">${br.toFixed(1)}<span class="u">%</span></div><div class="l">Intensity, ${dateTxt}</div></div>
          <div class="stat"><div class="v num">${du.toFixed(1)}<span class="u">%</span></div><div class="l">Duration, ${dateTxt}</div></div>
          <div class="stat"><div class="v num" style="font-size:24px">${main ? span(main.points) : '—'}</div><div class="l">${main ? esc(main.name) : ''} today</div></div>
          <div class="stat"><div class="v num" style="font-size:24px">${main ? span((base.find(b => b.name === main.name) || {}).points || []) : '—'}</div><div class="l">On the longest day</div></div>
        </div>
        ${ask === 'sea-on' ? `<div class="warnbox" style="margin-top:12px">Turning on saves the controller's current schedule as the longest, brightest day and sends today's version now: ${br.toFixed(0)}% intensity and ${du.toFixed(0)}% duration, squeezed toward ${hhmm(mid)}. <div class="row" style="margin-top:8px"><button class="btn pri" data-sea="on-yes">Turn on now</button><button class="btn" data-sea="cancel">Cancel</button></div></div>` : ''}
        ${ask === 'sea-rebase' ? `<div class="warnbox" style="margin-top:12px">This replaces the saved longest-day schedule with what the controller runs right now, which is today's already-reduced schedule. Only do this after setting the controller back to your full summer schedule. <div class="row" style="margin-top:8px"><button class="btn danger" data-sea="rebase-yes">Replace longest day</button><button class="btn" data-sea="cancel">Cancel</button></div></div>` : ''}
        ${ask === 'sea-off' ? `<div class="warnbox" style="margin-top:12px">Turning off stops the daily updates. The controller keeps today's schedule until you change it. <div class="row" style="margin-top:8px"><button class="btn danger" data-sea="off-yes">Turn off</button><button class="btn" data-sea="cancel">Cancel</button></div></div>` : ''}
      </section>
      <div class="seagrid"><div class="panel"><section class="box"><div class="hd"><h2>Today against the longest day</h2><div class="r"><label class="f" style="flex-direction:row;align-items:center;gap:8px"><span>Midday</span><input type="time" step="300" value="${S.sea.midday}" data-sea-mid style="width:auto"></label></div></div>
        <div class="chartwrap"><svg class="chart view" id="seaDay"></svg></div>
        <div class="legend"><span><i class="d" style="border-color:var(--muted)"></i>longest day</span><span><i style="border-color:var(--fg)"></i>today</span><span><i class="d" style="border-color:var(--info)"></i>midday ${hhmm(mid)}</span></div>
        <table class="t" style="margin-top:10px"><thead><tr><th>Schedule</th><th>Longest day</th><th>Today</th><th>Follows the season</th></tr></thead><tbody>
        ${base.map((b, i) => `<tr><td><span class="st"><i style="background:${gcol(b.name)}"></i>${esc(b.name)}</span></td><td class="num">${span(b.points)} · ${pct(dayStats(b.points).peak)}</td><td class="num">${span(today[i].points)} · ${pct(dayStats(today[i].points).peak)}</td>
          <td><select class="inp" data-sea-mode="${esc(b.name)}" style="width:auto"><option value="both"${modeOf(b.name) === 'both' ? ' selected' : ''}>Duration and intensity</option><option value="time"${modeOf(b.name) === 'time' ? ' selected' : ''}>Duration only</option><option value="fixed"${modeOf(b.name) === 'fixed' ? ' selected' : ''}>Fixed</option></select></td></tr>`).join('')}</tbody></table>
        <p class="note">As days shorten, each point moves toward midday by the duration percent and its level is multiplied by the intensity percent.</p></section>
      <section class="box"><div class="hd"><h2>Seasonal table</h2><div class="r muted" style="font-size:12.5px">Percent of the longest day. Days between rows are interpolated.</div></div>
        <div class="ttable">${[0, 1, 2, 3].map(c => `<div class="tcol">${hd}${rs.slice(c * per, (c + 1) * per).map(row).join('')}</div>`).join('')}</div></section></div>
      <div class="panel">
        <section class="box"><div class="hd"><h2>Through the year</h2></div><svg class="chart view" id="seaYear"></svg>
          <div class="legend"><span><i style="border-color:#d29c00"></i>intensity</span><span><i style="border-color:var(--acc)"></i>duration</span></div></section>
        <section class="box"><div class="hd"><h2>Fill the table</h2></div>
          <label class="f"><span>Reef location</span><select data-sea-reef><option value="">Manual table entry</option>${REEFS.map(r => `<option value="${r[0]}"${reefSel === r[0] ? ' selected' : ''}>${r[1]} (${Math.abs(r[2]).toFixed(1)}°${r[2] >= 0 ? 'N' : 'S'})</option>`).join('')}</select></label>
          <p class="note">Fills the table from that reef's day length and noon sun angle.</p>
          <div class="row" style="margin-top:10px"><label class="f"><span>Longest day</span><select id="fLong"><option value="06-21">June 21 (north)</option><option value="12-21">December 21 (south)</option></select></label>
            <label class="f"><span>Shortest-day intensity %</span><input type="number" id="fB" min="1" max="100" value="66"></label>
            <label class="f"><span>Shortest-day duration %</span><input type="number" id="fD" min="10" max="100" value="78"></label></div>
          <div style="margin-top:10px"><button class="btn" data-sea="fill">Fill table</button></div></section>
      </div></div>
`;
    // day chart
    const svg = $('seaDay'), w = Math.max(280, svg.parentElement.clientWidth || 600), h = w < 520 ? 210 : 250;
    const L = 36, R = 10, T = 14, B = 24, iw = w - L - R, ih = h - T - B, X = m => L + m / 1440 * iw, Y = v => T + ih - v / FULL * ih;
    let g = '';
    for (let q = 0; q <= 1000; q += 250) g += `<line x1="${L}" x2="${w - R}" y1="${Y(q)}" y2="${Y(q)}" stroke="var(--grid)"/><text x="${L - 6}" y="${Y(q) + 4}" text-anchor="end" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${q / 10}%</text>`;
    for (let m = 0; m <= 1440; m += (iw < 420 ? 360 : 180)) g += `<text x="${X(m)}" y="${h - 7}" text-anchor="${m === 1440 ? 'end' : m === 0 ? 'start' : 'middle'}" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${m === 1440 ? '24:00' : hhmm(m)}</text>`;
    const path = pts => { let d = ''; for (let m = 0; m <= 1440; m += 5) d += `${m ? 'L' : 'M'}${X(m).toFixed(1)},${Y(curveAt(pts, m * 60)).toFixed(1)}`; return d; };
    base.forEach((b, i) => { const col = gcol(b.name);
      g += `<path d="${path(b.points)}" fill="none" stroke="${col}" stroke-width="1.5" stroke-dasharray="5 4" opacity=".7"/><path d="${path(today[i].points)}" fill="none" stroke="${col}" stroke-width="2.4"/>`; });
    g += `<line x1="${X(mid)}" x2="${X(mid)}" y1="${T}" y2="${T + ih}" stroke="var(--info)" stroke-dasharray="3 3"/>`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('height', h); svg.innerHTML = g;
    // year chart
    const yc = $('seaYear'), W = Math.max(260, yc.parentElement.clientWidth - 2 || 500), H = 230, pl = 36, pr = 10, pt = 10, pb = 24, yiw = W - pl - pr, yih = H - pt - pb;
    const rows = S.sea.table.map(r => [doy(r[0]), +r[1], +r[2]]);
    const lo = Math.max(0, Math.floor((Math.min(...rows.map(r => Math.min(r[1], r[2]))) - 5) / 10) * 10);
    const YX = d => pl + d / 364 * yiw, YY = q => pt + yih - (q - lo) / (100 - lo) * yih;
    let yh = '';
    for (let q = lo; q <= 100; q += 10) yh += `<line x1="${pl}" x2="${W - pr}" y1="${YY(q)}" y2="${YY(q)}" stroke="var(--grid)"/><text x="${pl - 6}" y="${YY(q) + 4}" text-anchor="end" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${q}%</text>`;
    MON.forEach((m, i) => { if (yiw < 360 && i % 2) return; const x = YX(doy(String(i + 1).padStart(2, '0') + '-01')); yh += `<text x="${x + 2}" y="${H - 7}" font-size="10.5" fill="var(--faint)" font-family="var(--mono)">${m}</text>`; });
    [[0, '#d29c00'], [1, 'var(--acc)']].forEach(([k, col]) => { yh += `<path d="M${[...Array(365)].map((_, d) => `${YX(d).toFixed(1)},${YY(sFactors(S.sea.table, d)[k]).toFixed(1)}`).join('L')}" fill="none" stroke="${col}" stroke-width="2"/>`; });
    yh += `<line x1="${YX(ty)}" x2="${YX(ty)}" y1="${pt}" y2="${pt + yih}" stroke="var(--fg)" stroke-dasharray="3 3" opacity=".6"/>`;
    yc.setAttribute('viewBox', `0 0 ${W} ${H}`); yc.setAttribute('height', H); yc.innerHTML = yh;
  }
  $('p-seasons').addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.tb) { const [i, k] = el.dataset.tb.split(':').map(Number); S.sea.table[i][k] = clamp(Math.round(+el.value || 0), k === 1 ? 1 : 10, 100); }
    else if (el.dataset.seaMode != null) S.sea.modes[el.dataset.seaMode] = el.value;
    else if (el.hasAttribute('data-sea-mid') && el.value) S.sea.midday = el.value;
    else if (el.hasAttribute('data-sea-reef')) { if (!el.value) return; S.sea.table = reefTable(el.value, S.sea.table.map(r => r[0])); }
    else return;
    render(true);
  });
  $('p-seasons').addEventListener('click', e => {
    const b = e.target.closest('[data-sea]'); if (!b) return; const a = b.dataset.sea;
    const settings = () => ({ table: S.sea.table, midday: S.sea.midday, modes: Object.fromEntries(seaBase().map(x => [x.name, S.sea.modes[x.name] || 'both'])) });
    const done = (data, ok) => run(async () => { await api.call('seasonal_configure', data); S.sea = null; S.confirm = null; }, ok);
    if (a === 'fill') { S.sea.table = sAutofill($('fLong').value, clamp(+$('fB').value, 1, 100), clamp(+$('fD').value, 10, 100)); render(); }
    else if (a === 'discard') { seaLoad(); render(); }
    else if (a === 'save') done(settings(), 'Seasonal settings saved');
    else if (a === 'on') { S.confirm = 'sea-on'; render(); }
    else if (a === 'on-yes') done({ ...settings(), enabled: true }, 'Seasons on. Today\'s schedule was sent to the controller.');
    else if (a === 'off') { S.confirm = 'sea-off'; render(); }
    else if (a === 'off-yes') done({ enabled: false }, 'Seasons off');
    else if (a === 'rebase') { S.confirm = 'sea-rebase'; render(); }
    else if (a === 'rebase-yes') run(async () => { await api.call('seasonal_capture_base'); S.sea = null; S.confirm = null; }, 'Longest-day schedule replaced');
    else if (a === 'apply') run(() => api.call('seasonal_apply'), 'Today\'s seasonal schedule sent');
    else if (a === 'cancel') { S.confirm = null; render(); }
  });

  /* ---------- SETUP WIZARD ---------- */
  function refC() { // the controller's settings with longest-day curves when Seasons is on
    const c = clone(S.C), v = S.data.seasonal || {};
    if (v.enabled && v.base) c.groups.forEach(G => { const b = v.base.find(x => x.name === G.name); if (b) G.points = b.points.map(p => p.slice()); });
    return c;
  }
  const WSTEPS = ['Start', 'Clock', 'Tanks', 'Lights', 'Schedules', 'Brightness', 'Behavior', 'Seasons', 'Review'];
  function wizStart() {
    const c = refC(), tanks = [];
    const tankOf = name => { const m = String(name).match(/^(.*?):\s*/); return m ? m[1] : (c.setup && c.setup.name) || 'My Reef'; };
    c.groups.forEach(G => { const t = tankOf(G.name); if (!tanks.includes(t)) tanks.push(t); });
    if (!tanks.length) tanks.push((c.setup && c.setup.name) || 'My Reef');
    const outs = c.jacks.map((J, j) => {
      let tank = -1;
      [0, 1].forEach(sd => { const k = J.ch[sd]; if (tank < 0 && inUse(c, j * 2 + sd) && c.groups[k.group]) tank = tanks.indexOf(tankOf(c.groups[k.group].name)); });
      if (tank < 0 && J.fixture !== 'none') tank = 0;
      return { fixture: J.fixture, count: J.count | 0 || 1, len: J.len | 0, name: J.name, tank, watts: (J.watts || [0, 0]).slice() };
    });
    const want = IANA_TZ[S.data.ha_tz];
    S.wiz = { step: 0, tz: want || c.tz, tanks, outs, shapes: {}, intensity: c.intensity, accl: { ...(c.accl || { on: false, startPct: 75, days: 30, start: 0 }) },
      rampSec: c.rampSec, fadeSec: c.fadeSec, floor: c.floor, costMils: c.costMils, seasons: !!(S.data.seasonal || {}).enabled, err: '' };
  }
  function wizNeeded() { // schedules the lights need, in order: "<Tank>: <Kind>"
    const W = S.wiz, out = [];
    W.outs.forEach((o, j) => {
      if (o.fixture === 'none' || o.tank < 0) return;
      const F = FIXTURES[o.fixture] || {}, sides = o.fixture === 'other' || F.sides === 2 ? [0, 1] : [0];
      sides.forEach(sd => { const kind = kindOf({ fixture: o.fixture }, sd), name = `${W.tanks[o.tank]}: ${kind}`; if (!out.find(x => x.name === name)) out.push({ name, kind }); });
    });
    return out;
  }
  function wizShape(name, kind) {
    const W = S.wiz;
    if (!W.shapes[name]) {
      const G = refC().groups.find(g => g.name === name);
      const def = kind === 'Blue' ? { on: 540, off: 1290, ramp: 120, peak: 60 } : kind === 'White' ? { on: 660, off: 1170, ramp: 120, peak: 60 } : { on: 600, off: 1200, ramp: 120, peak: 50 };
      W.shapes[name] = G ? { keep: true, ...shapeOf(G.points) } : { keep: false, ...def };
    }
    return W.shapes[name];
  }
  function wizBuild() {
    const W = S.wiz, c = refC(), old = c.groups, need = wizNeeded();
    const groups = need.map(({ name, kind }) => {
      const G = old.find(g => g.name === name), sh = wizShape(name, kind);
      const g = G ? clone(G) : { name, color: KIND_COLOR[kind] ?? 6, aq: 0, role: '', points: [] };
      if (!sh.keep || !G) g.points = shapePoints(sh);
      return g;
    });
    c.tz = W.tz; c.expert = true;
    W.outs.forEach((o, j) => { if (o.name && o.name !== c.jacks[j].name) setJName(c, j, o.name); });
    c.jacks = c.jacks.map((J, j) => {
      const o = W.outs[j], F = FIXTURES[o.fixture] || {}, N = clone(J);
      N.fixture = o.fixture; N.count = o.count; N.len = o.len; N.name = o.name || `Connector ${j + 1}`;
      N.watts = o.fixture === 'other' ? o.watts.slice() : productWatts(o.fixture, o.len);
      [0, 1].forEach(sd => {
        const on = o.fixture !== 'none' && o.tank >= 0 && (sd === 0 || F.sides === 2 || o.fixture === 'other');
        N.ch[sd].group = on ? groups.findIndex(g => g.name === `${W.tanks[o.tank]}: ${kindOf({ fixture: o.fixture }, sd)}`) : -1;
      });
      return N;
    });
    c.photos = (c.photos || []).map(P => ({ ...P, lvl: groups.map(g => { const i = old.findIndex(x => x.name === g.name); return i >= 0 ? (P.lvl[i] || 0) : 0; }) }));
    c.groups = groups;
    c.intensity = W.intensity; c.accl = { ...W.accl };
    (c.aqs || []).forEach(aq => { if (aq.accl) Object.assign(aq.accl, c.accl); if ('intensity' in aq) aq.intensity = W.intensity; });
    c.rampSec = W.rampSec; c.fadeSec = W.fadeSec; c.floor = W.floor; c.costMils = W.costMils;
    return c;
  }
  function diffList(A, B) {
    const out = [], tzs = S.data.timezones || {};
    if (A.tz !== B.tz) out.push(`Time zone: ${tzs[A.tz] || A.tz} → ${tzs[B.tz] || B.tz}`);
    const an = A.groups.map(g => g.name), bn = B.groups.map(g => g.name);
    bn.filter(n => !an.includes(n)).forEach(n => out.push(`New schedule: ${n}`));
    an.filter(n => !bn.includes(n)).forEach(n => out.push(`Removed schedule: ${n} (no light uses it)`));
    B.groups.forEach(g => { const o = A.groups.find(x => x.name === g.name); if (o && JSON.stringify(o.points) !== JSON.stringify(g.points)) { const s0 = dayStats(o.points), s1 = dayStats(g.points); out.push(`${g.name} curve: ${hm(s0.on)} → ${hm(s1.on)} lit, peak ${pct(s0.peak)} → ${pct(s1.peak)}`); } else if (o && o.color !== g.color) out.push(`${g.name}: new colour`); });
    B.jacks.forEach((J, j) => { const O = A.jacks[j], bits = [];
      if (O.fixture !== J.fixture) bits.push(`${FIXTURES[O.fixture].label} → ${FIXTURES[J.fixture].label}`);
      if (O.count !== J.count) bits.push(`${O.count} → ${J.count} lights`);
      if (O.name !== J.name) bits.push(`named "${J.name}"`);
      if ((O.len | 0) !== (J.len | 0) && FIXTURES[J.fixture].helix) bits.push(`Helix size ${(J.len | 0) + 1}`);
      [0, 1].forEach(sd => { const a = A.groups[O.ch[sd].group], b = B.groups[J.ch[sd].group]; if ((a && a.name) !== (b && b.name) && (inUse(B, j * 2 + sd) || inUse(A, j * 2 + sd))) bits.push(`${colorOf(B, j * 2 + sd) || 'light'} uses ${b ? b.name : 'no schedule'}`); });
      if (bits.length) out.push(`Connector ${j + 1}: ${bits.join(', ')}`); });
    if (A.intensity !== B.intensity) out.push(`Master dimmer: ${A.intensity}% → ${B.intensity}%`);
    const aa = A.accl || {}, ba = B.accl || {};
    if (!!aa.on !== !!ba.on) out.push(`Acclimation ${ba.on ? `on: ${ba.startPct}% → 100% over ${ba.days} days` : 'off'}`);
    else if (ba.on && (aa.startPct !== ba.startPct || aa.days !== ba.days || aa.start !== ba.start)) out.push(`Acclimation: ${ba.startPct}% → 100% over ${ba.days} days from ${fmtDate(ba.start, false)}`);
    [['rampSec', 'Soft start', ' s'], ['fadeSec', 'Mode fade', ' s'], ['floor', 'Lowest dim level', '%']].forEach(([k, l, u]) => { if (A[k] !== B[k]) out.push(`${l}: ${A[k]}${u} → ${B[k]}${u}`); });
    if (A.costMils !== B.costMils) out.push(`Electricity price: $${(A.costMils / 1000).toFixed(3)} → $${(B.costMils / 1000).toFixed(3)}`);
    if (!A.expert && B.expert) out.push('Controller page switches to Expert, so it keeps these curves');
    return out;
  }
  function renderSetup() {
    const p = $('p-setup');
    if (!S.wiz) wizStart();
    const W = S.wiz, step = W.step, s = st(), tzs = S.data.timezones || {};
    const prog = `<div class="wprog">${WSTEPS.map((n, i) => `<button class="wdot${i === step ? ' on' : i < step ? ' done' : ''}" data-wgo="${i}" ${i > step ? 'disabled' : ''}><b>${i + 1}</b><span>${n}</span></button>`).join('')}</div>`;
    let body = '';
    if (step === 0) {
      body = `<h2>Set up your lights</h2><p class="lead">Eight short steps: clock, tanks, which light is on which connector, a schedule for each colour, brightness, behavior and seasons. You'll see every change before anything is sent. Nothing changes on the controller until you tap <b>Send to controller</b> at the end.</p>
        <p class="note">Your current settings are filled in. Change only what you want; Next keeps the rest.</p>`;
    } else if (step === 1) {
      const want = IANA_TZ[S.data.ha_tz];
      body = `<h2>Clock</h2><p class="lead">Schedules run on the controller's own clock. Its time zone should match yours.</p>
        <div class="row"><label class="f"><span>Time zone</span><select data-w="tz">${Object.entries(tzs).map(([k, l]) => `<option value="${esc(k)}"${k === W.tz ? ' selected' : ''}>${esc(l)}${k === want ? ' (same as Home Assistant)' : ''}</option>`).join('')}</select></label>
        <button class="btn" data-act="sync_clock">Set clock from Home Assistant now</button></div>
        <p class="note">It's ${$('clock').textContent} on the controller right now${S.C.tz !== W.tz ? `, on ${esc(tzs[S.C.tz] || S.C.tz)}` : ''}.</p>`;
    } else if (step === 2) {
      body = `<h2>Tanks</h2><p class="lead">Lights on the same tank share one schedule per colour. Most people have one tank.</p>
        <div class="wlist">${W.tanks.map((t, i) => `<div class="row" style="align-items:center"><label class="f"><span>Tank ${i + 1}</span><input data-w-tank="${i}" value="${esc(t)}" maxlength="20"></label>
          ${W.tanks.length > 1 ? `<button class="x" data-w-tank-del="${i}" title="Remove tank" ${W.outs.some(o => o.tank === i) ? 'disabled' : ''}>×</button>` : ''}</div>`).join('')}</div>
        <div style="margin-top:10px"><button class="btn sm" data-w-tank-add ${W.tanks.length >= 4 ? 'disabled' : ''}>+ Add tank</button></div>
        <p class="note">Schedules get the tank's name, for example "${esc(W.tanks[0])}: Blue". A tank can't be removed while a light is on it.</p>`;
    } else if (step === 3) {
      body = `<h2>Lights</h2><p class="lead">What's plugged into each of the controller's four connectors. Tap Flash to see which light it is.</p>
        <div class="outs">${W.outs.map((o, j) => { const F = FIXTURES[o.fixture] || {}, sides = o.fixture === 'none' ? [] : o.fixture === 'other' || F.sides === 2 ? [0, 1] : [0];
          return `<section class="box"><div class="hd"><b style="font:700 18px var(--display)">Connector ${j + 1}</b><div class="r">${o.fixture !== 'none' ? `<button class="btn sm" data-ident="${j}">Flash</button>` : ''}</div></div>
            <div class="row"><label class="f"><span>What's plugged in</span><select data-w-out="${j}" data-k="fixture">${Object.entries(FIXTURES).map(([k, f]) => `<option value="${k}"${k === o.fixture ? ' selected' : ''}>${f.label}</option>`).join('')}</select></label>
            ${o.fixture !== 'none' ? `<label class="f"><span>Name</span><input data-w-out="${j}" data-k="name" value="${esc(o.name)}" maxlength="32"></label>` : ''}</div>
            ${o.fixture !== 'none' ? `<div class="row" style="margin-top:10px">
              <label class="f"><span>Tank</span><select data-w-out="${j}" data-k="tank">${W.tanks.map((t, i) => `<option value="${i}"${o.tank === i ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
              <div class="f" style="flex:0 0 auto"><span>Lights on this connector</span><div class="cnt"><button data-w-cnt="${j}" data-d="-1" aria-label="Fewer">−</button><span>${o.count}</span><button data-w-cnt="${j}" data-d="1" aria-label="More">+</button></div></div>
              ${F.helix ? `<label class="f"><span>Helix size</span><select data-w-out="${j}" data-k="len">${HELIX_W.map((w, i) => `<option value="${i}"${o.len === i ? ' selected' : ''}>Size ${i + 1}</option>`).join('')}</select></label>` : ''}
              </div>` : ''}</section>`; }).join('')}</div>
        <p class="note">Daisy-chained lights on one connector dim together.</p>`;
    } else if (step === 4) {
      const need = wizNeeded();
      body = `<h2>Schedules</h2><p class="lead">One schedule for each colour on each tank. Keep the curve you have, or describe a simple day and it's built for you.</p>
        ${(S.data.seasonal || {}).enabled ? '<p class="note" style="margin-top:0">Seasons is on: these are your longest-day (summer) curves. Each night Home Assistant shortens and dims them.</p>' : ''}
        ${need.length ? need.map(({ name, kind }) => { const sh = wizShape(name, kind), G = refC().groups.find(g => g.name === name), oo = G ? onOff(G.points) : null;
          return `<section class="box wsched"><div class="hd"><span class="st"><i style="background:${GCOL[(G ? G.color : KIND_COLOR[kind] ?? 6) % 12]}"></i><b>${esc(name)}</b></span>
            <div class="r"><div class="seg"><button data-w-keep="${esc(name)}" data-v="1" class="${sh.keep && G ? 'on' : ''}" ${G ? '' : 'disabled'}>Keep my curve</button><button data-w-keep="${esc(name)}" data-v="0" class="${sh.keep && G ? '' : 'on'}">Simple day</button></div></div></div>
            ${sh.keep && G ? `<p class="note" style="margin-top:0">${G.points.length} points, lit ${hm(dayStats(G.points).on)}, peak ${pct(dayStats(G.points).peak)}.${oo && oo.dark < 60 ? ' <b style="color:var(--warn)">This curve never goes properly dark at night.</b> A simple day fixes that.' : ''}</p>`
              : `<div class="row"><label class="f"><span>Lights on</span><input type="time" step="300" value="${hhmm(sh.on)}" data-w-sh="${esc(name)}" data-k="on"></label>
                <label class="f"><span>Lights off</span><input type="time" step="300" value="${hhmm(sh.off)}" data-w-sh="${esc(name)}" data-k="off"></label>
                <label class="f"><span>Ramp (minutes)</span><input type="number" min="1" max="360" step="5" value="${sh.ramp}" data-w-sh="${esc(name)}" data-k="ramp"></label>
                <label class="f"><span>Peak %</span><input type="number" min="0" max="100" value="${sh.peak}" data-w-sh="${esc(name)}" data-k="peak"></label></div>
                <p class="note">Ramps up from ${hhmm(sh.on)} to ${sh.peak}% by ${hhmm(sh.on + sh.ramp)}, holds until ${hhmm(sh.off - sh.ramp)}, and is dark from ${hhmm(sh.off)}. Lit ${hm(sh.off - sh.on)}.</p>`}
            <div class="chartwrap" style="margin-top:8px"><svg class="chart view" data-w-chart="${esc(name)}"></svg></div></section>`; }).join('') : '<p class="note">No lights are set up yet. Go back to Lights.</p>'}`;
    } else if (step === 5) {
      const a = W.accl;
      body = `<h2>Brightness</h2><p class="lead">The master dimmer scales every schedule. Acclimation starts dimmer and climbs to full over some days: use it for new lights or new corals.</p>
        <div class="sl"><label><span>Master dimmer</span></label><input type="range" min="10" max="100" value="${W.intensity}" data-w="intensity"><span class="val num">${W.intensity}%</span></div>
        <div class="row" style="margin-top:14px;align-items:center"><button class="tgl" role="switch" aria-checked="${!!a.on}" data-w-accl><span class="k"></span>Acclimation</button></div>
        ${a.on ? `<div class="row" style="margin-top:10px"><label class="f"><span>Start at %</span><input type="number" min="10" max="100" value="${a.startPct}" data-w-a="startPct"></label>
          <label class="f"><span>Over days</span><input type="number" min="1" max="120" value="${a.days}" data-w-a="days"></label>
          <label class="f"><span>From</span><input type="date" value="${a.start ? new Date(a.start * 1000).toISOString().slice(0, 10) : ''}" data-w-a="start"></label></div>
          <p class="note">Today: ${pct1(acclFactor({ accl: a }, nowEpoch()))} of the schedule.</p>` : ''}`;
    } else if (step === 6) {
      body = `<h2>Behavior</h2><p class="lead">How the lights act after a power cut and when modes change. The defaults suit most people.</p>
        ${[['rampSec', 'Soft start after a power cut', 0, 600, 10, ' s'], ['fadeSec', 'Fade when changing modes', 0, 30, 1, ' s'], ['floor', 'Lowest dim level', 0, 40, 1, '%']].map(([k, l, mn, mx, sp, u]) => `<div class="sl"><label><span>${l}</span></label><input type="range" min="${mn}" max="${mx}" step="${sp}" value="${W[k]}" data-w="${k}"><span class="val num">${W[k]}${u}</span></div>`).join('')}
        <p class="note">Some drivers flicker when dimmed very low; anything between 0 and the lowest dim level is raised to it.</p>`;
    } else if (step === 7) {
      const v = S.data.seasonal || {}, [br, du] = sFactors((v.table || DEFAULT_TABLE), todayDoy());
      body = `<h2>Seasons</h2><p class="lead">Your schedule is the longest, brightest day of the year. Each night Home Assistant shortens the day and dims it to match the season, then sends it to the controller.</p>
        <div class="row" style="align-items:center"><button class="tgl" role="switch" aria-checked="${W.seasons}" data-w-sea><span class="k"></span>${v.enabled ? 'Keep seasonal lighting on' : 'Turn on seasonal lighting after sending'}</button></div>
        <p class="note">Today that means ${br.toFixed(0)}% intensity and ${du.toFixed(0)}% duration, centred on ${esc(v.midday || '15:50')}. The table, midday and reef location are on the Seasons tab.</p>`;
    } else if (step === 8) {
      let built, list = [];
      try { built = wizBuild(); list = diffList(refC(), built); } catch (e) { W.err = e.message; }
      const sv = S.data.seasonal || {}, seaChange = W.seasons !== !!sv.enabled;
      body = `<h2>Review</h2><p class="lead">${list.length || seaChange ? 'These changes go to the controller when you tap Send.' : 'Nothing to change. Your controller already matches.'}</p>
        <ul class="chks">${list.map(t => `<li class="chk"><i class="sev"></i><div class="c"><span style="color:var(--fg)">${esc(t)}</span></div></li>`).join('')}
        ${seaChange ? `<li class="chk"><i class="sev"></i><div class="c"><span style="color:var(--fg)">Seasonal lighting ${W.seasons ? 'on: the schedule above becomes the longest day' : 'off'}</span></div></li>` : ''}</ul>
        ${built ? `<div class="chartwrap" style="margin-top:12px"><svg class="chart view" id="wizChart"></svg></div>` : ''}
        ${W.err ? `<div class="errbox" style="margin-top:10px">${esc(W.err)}</div>` : ''}`;
    }
    const last = step === WSTEPS.length - 1;
    p.innerHTML = `<section class="box wiz">${prog}<div class="wbody">${body}</div>
      ${W.err && step !== 8 ? `<div class="errbox" style="margin-top:10px">${esc(W.err)}</div>` : ''}
      <div class="wnav">${step ? '<button class="btn" data-wnav="-1">Back</button>' : ''}<span class="spacer"></span>
        ${step ? '<button class="btn" data-wnav="reset">Start over</button>' : ''}
        ${last ? '<button class="btn pri" data-wnav="send">Send to controller</button>' : `<button class="btn pri" data-wnav="1">${step ? 'Next' : 'Start'}</button>`}</div></section>`;
    const on = p.querySelector('.wdot.on'), bar = p.querySelector('.wprog');
    if (on && bar) bar.scrollLeft = on.offsetLeft - bar.clientWidth / 2 + on.clientWidth / 2;
    if (step === 4) root.querySelectorAll('[data-w-chart]').forEach(svg => {
      const name = svg.dataset.wChart, need = wizNeeded().find(x => x.name === name), sh = wizShape(name, need.kind), G = refC().groups.find(g => g.name === name);
      const tmp = { ...S.D, groups: [{ name, color: G ? G.color : KIND_COLOR[need.kind] ?? 6, points: sh.keep && G ? G.points : shapePoints(sh) }], expert: true, intensity: 100 };
      const keep = S.D; S.D = tmp; chartSVG(svg, { h: 140, groups: [0] }); S.D = keep;
    });
    if (step === 8 && $('wizChart')) { try { const keep = S.D; S.D = wizBuild(); chartSVG($('wizChart'), { h: 200 }); S.D = keep; } catch (e) { /* shown above */ } }
  }
  function wizCheck(step) {
    const W = S.wiz;
    if (step === 2 && W.tanks.some(t => !t.trim())) return 'Give every tank a name.';
    if (step === 2 && new Set(W.tanks.map(t => t.trim().toLowerCase())).size !== W.tanks.length) return 'Two tanks have the same name.';
    if (step === 3 && !W.outs.some(o => o.fixture !== 'none')) return 'Pick at least one light.';
    if (step === 3 && wizNeeded().length > MAX_GROUPS) return `That needs ${wizNeeded().length} schedules; the controller holds ${MAX_GROUPS}.`;
    if (step === 4) for (const { name, kind } of wizNeeded()) {
      const sh = wizShape(name, kind); if (sh.keep && refC().groups.find(g => g.name === name)) continue;
      if (!(sh.off > sh.on)) return `${name}: lights off must be after lights on (the same day).`;
      if (sh.ramp * 2 > sh.off - sh.on) return `${name}: ramps are longer than the day.`;
      if (!(sh.peak >= 0 && sh.peak <= 100)) return `${name}: peak must be 0–100%.`;
    }
    return '';
  }
  $('p-setup').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || !S.wiz) return;
    const W = S.wiz, ds = t.dataset;
    if (ds.wnav === '1') { W.err = wizCheck(W.step); if (!W.err) W.step++; render(); return; }
    if (ds.wnav === '-1') { W.err = ''; W.step--; render(); return; }
    if (ds.wnav === 'reset') { S.wiz = null; render(); return; }
    if (ds.wgo != null) { W.err = ''; W.step = +ds.wgo; render(); return; }
    if (ds.wnav === 'send') { wizSend(); return; }
    if (t.hasAttribute('data-w-tank-add')) { W.tanks.push(`Tank ${W.tanks.length + 1}`); render(); return; }
    if (ds.wTankDel != null) { const i = +ds.wTankDel; W.tanks.splice(i, 1); W.outs.forEach(o => { if (o.tank > i) o.tank--; }); render(); return; }
    if (ds.wCnt != null) { const o = W.outs[+ds.wCnt]; o.count = clamp(o.count + +ds.d, 1, 8); render(); return; }
    if (ds.wKeep != null) { W.shapes[ds.wKeep].keep = ds.v === '1'; render(); return; }
    if (t.hasAttribute('data-w-accl')) { W.accl.on = !W.accl.on; if (W.accl.on && (!W.accl.start || W.accl.start + W.accl.days * 86400 < nowEpoch())) W.accl.start = nowEpoch(); render(); return; }
    if (t.hasAttribute('data-w-sea')) { W.seasons = !W.seasons; render(); return; }
  });
  $('p-setup').addEventListener('input', e => {
    const t = e.target, ds = t.dataset, W = S.wiz; if (!W) return;
    if (ds.wTank != null) { W.tanks[+ds.wTank] = t.value; return; }
    if (ds.wOut != null && ds.k === 'name') { W.outs[+ds.wOut].name = t.value; return; }
    if (ds.w && t.type === 'range') { W[ds.w] = +t.value; t.nextElementSibling.textContent = `${t.value}${ds.w === 'intensity' || ds.w === 'floor' ? '%' : ' s'}`; }
  });
  $('p-setup').addEventListener('change', e => {
    const t = e.target, ds = t.dataset, W = S.wiz; if (!W) return;
    if (ds.w === 'tz') W.tz = t.value;
    else if (ds.w === 'costMils') W.costMils = Math.round(clamp(+t.value, 0, 5) * 1000);
    else if (ds.wOut != null) {
      const o = W.outs[+ds.wOut];
      if (ds.k === 'fixture') { o.fixture = t.value; if (t.value !== 'none' && o.tank < 0) o.tank = 0; if (t.value === 'none') o.tank = -1; }
      else if (ds.k === 'tank') o.tank = +t.value;
      else if (ds.k === 'len') o.len = +t.value;
      else if (ds.k === 'w0' || ds.k === 'w1') o.watts[+ds.k[1]] = clamp(Math.round(+t.value), 0, 1000);
      else return;
    } else if (ds.wSh != null) {
      const sh = W.shapes[ds.wSh];
      if (ds.k === 'on' || ds.k === 'off') { if (!t.value) return; sh[ds.k] = toMin(t.value); }
      else sh[ds.k] = clamp(Math.round(+t.value), ds.k === 'ramp' ? 1 : 0, ds.k === 'ramp' ? 360 : 100);
    } else if (ds.wA) {
      if (ds.wA === 'start') W.accl.start = t.value ? Math.floor(new Date(t.value + 'T00:00').getTime() / 1000) : nowEpoch();
      else W.accl[ds.wA] = clamp(Math.round(+t.value), ds.wA === 'days' ? 1 : 10, ds.wA === 'days' ? 120 : 100);
    } else if (ds.w && t.type === 'range') { /* handled on input */ }
    else return;
    render(true);
  });
  async function wizSend() {
    const W = S.wiz;
    let built;
    try { built = wizBuild(); } catch (e) { W.err = e.message; render(); return; }
    const changed = JSON.stringify(built) !== JSON.stringify(refC()), sv = S.data.seasonal || {};
    try {
      if (changed) {
        await api.call('save_config', { config: built, base_gen: st().cfgGen }, true);
        S.C = clone(built); S.D = clone(built); S.baseGen = null;
      }
      if (W.seasons && !sv.enabled) await api.call('seasonal_configure', { enabled: true });
      else if (W.seasons && sv.enabled && changed) await api.call('seasonal_capture_base');
      else if (!W.seasons && sv.enabled) await api.call('seasonal_configure', { enabled: false });
      toast(changed ? 'Sent. The controller is using your new setup.' : 'Done. Nothing needed changing.');
      S.wiz = null; S.seaOrig = null; S.sea = null;
      root.querySelector('[data-tab="now"]').click();
      setTimeout(api.refresh, 300);
    } catch (e) { W.err = (e && e.message) || 'Could not send'; render(); }
  }

  /* ---------- events ---------- */
  const wrap = $('wrap');
  wrap.addEventListener('click', e => {
    const t = e.target.closest('button,[data-photo]'); if (!t) return;
    const ds = t.dataset, c = S.D;
    if (ds.goto) { root.querySelector(`[data-tab="${ds.goto}"]`).click(); return; }
    if (ds.mode) {
      if (ds.mode === 'auto') control('resume_schedule', {}, 'Back on the schedule');
      else if (ds.mode === 'manual') control('set_levels', { levels: (st().groups || []).map(v => v / 10) }, `Manual for ${S.data.manual_minutes > 30 ? '1 hour' : '30 minutes'}`);
      else if (ds.mode === 'photo') { const P = (S.C.photos || [])[0]; if (P) control('picture_mode', { picture: 1 }, `Picture mode: ${P.name}`); else toast('No picture presets yet'); }
      return;
    }
    if (ds.act === 'resume') { control('resume_schedule', {}, 'Back on the schedule'); return; }
    if (ds.act === 'sync_clock') { control('sync_clock', {}, 'Clock set from Home Assistant'); return; }
    if (ds.hold) { run(() => api.callEntity('select', 'select_option', 'manual_hold', { option: ds.hold === '30' ? '30 minutes' : '1 hour' })); S.data.manual_minutes = +ds.hold; render(); return; }
    if (ds.photo != null && !ds.pic) { const P = (S.C.photos || [])[+ds.photo]; control('picture_mode', { picture: +ds.photo + 1 }, P ? `Picture mode: ${P.name}` : ''); return; }
    if (ds.ident != null) { control('identify', { output: +ds.ident + 1 }, `Flashing connector ${+ds.ident + 1} for 6 seconds`); return; }
    if (t.hasAttribute('data-g-add')) {
      const i = c.groups.length; const used = new Set(c.groups.map(g => g.color));
      c.groups.push({ name: `Schedule ${i + 1}`, color: [...Array(12).keys()].find(k => !used.has(k)) ?? 6, aq: 0, role: '', points: [[540, 0], [660, 600], [1140, 600], [1260, 0]] });
      (c.photos || []).forEach(P => { while (P.lvl.length < c.groups.length) P.lvl.push(0); });
      render(); return;
    }
    if (t.hasAttribute('data-g-del')) {
      const gi = +ds.gDel, used = usedGroups(c)[gi];
      if (used && !t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Lights use it. Tap again'; t.classList.add('btn', 'sm', 'danger'); return; }
      c.groups.splice(gi, 1);
      c.jacks.forEach(J => J.ch.forEach(k => { if (k.group === gi) k.group = -1; else if (k.group > gi) k.group--; }));
      (c.photos || []).forEach(P => P.lvl.splice(gi, 1));
      render(); return;
    }
    if (ds.gColnext != null) { const G = c.groups[+ds.gColnext]; G.color = (G.color + 1) % 12; render(); return; }
    if (ds.rdel != null) { const t0 = +ds.rdel; c.groups.forEach(G => { if (G.points.length > 1) G.points = G.points.filter(q => q[0] !== t0); }); S.selT = null; render(); return; }
    if (t.hasAttribute('data-pt-add')) {
      const ms = [...new Set(c.groups.flatMap(G => G.points.map(q => q[0])))].sort((x, y) => x - y);
      let best = 720, gap = -1;
      for (let k = 0; k < ms.length; k++) { const a = ms[k], b = k + 1 < ms.length ? ms[k + 1] : ms[0] + 1440; if (b - a > gap) { gap = b - a; best = Math.round(((a + b) / 2) / 5) * 5 % 1440; } }
      c.groups.forEach(G => { if (G.points.length < MAX_POINTS && !G.points.some(q => q[0] === best)) { G.points.push([best, curveAt(G.points, best * 60)]); G.points.sort((x, y) => x[0] - y[0]); } });
      S.selT = best; render(); return;
    }
    if (t.hasAttribute('data-accl-on')) { const a = c.accl; a.on = !a.on; if (a.on && (!a.start || a.start + a.days * 86400 < nowEpoch())) a.start = nowEpoch(); syncAqs(); render(); return; }
    if (t.hasAttribute('data-accl-restart')) { c.accl.start = nowEpoch(); syncAqs(); render(); return; }
    if (ds.cnt != null) { const J = c.jacks[+ds.cnt]; J.count = clamp((J.count | 0) + +ds.d, 1, 8); render(); return; }
    if (ds.min && ds.pic != null) { c.photos[+ds.pic].minutes = +ds.min; render(); return; }
    if (ds.picDel != null) { c.photos.splice(+ds.picDel, 1); render(); return; }
    if (t.hasAttribute('data-pic-add') || t.hasAttribute('data-pic-cur')) {
      c.photos = c.photos || [];
      const cur = t.hasAttribute('data-pic-cur');
      c.photos.push({ name: cur ? 'Saved look' : `Picture ${c.photos.length + 1}`, minutes: 30, aq: 0, lvl: c.groups.map((_, i) => cur ? ((st().groups || [])[i] || 0) : 500) });
      render(); return;
    }
    if (ds.tzFix) { c.tz = ds.tzFix; render(); return; }
    if (ds.expert != null) { c.expert = ds.expert === '1'; render(); return; }
    if (ds.ota) { control('firmware', { action: ds.ota, server_url: (root.querySelector('[data-ota-url]') || {}).value || undefined }, ds.ota === 'check' ? 'Checking for an update…' : 'Installing…'); return; }
    if (t.hasAttribute('data-ota-auto')) { const on = t.getAttribute('aria-checked') !== 'true'; control('firmware', { auto: on }, on ? 'Updates install automatically' : 'Automatic updates off'); return; }
    if (t.hasAttribute('data-backup')) { download(); return; }
    if (t.hasAttribute('data-wifi-join')) {
      if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = `Join ${S.wifi.ssid}? Tap again`; return; }
      control('set_wifi', { ssid: S.wifi.ssid, password: S.wifi.pass }, 'Sent. The controller restarts to join.'); S.wifi = { ssid: '', pass: '' }; return;
    }
    if (t.hasAttribute('data-reset-go') && S.confirmReset === 'ERASE') { S.confirmReset = ''; control('factory_reset', { confirm: true }, 'Settings erased'); return; }
  });

  function syncAqs() { (S.D.aqs || []).forEach(aq => { if (aq.accl) Object.assign(aq.accl, S.D.accl); }); }

  wrap.addEventListener('pointerdown', e => { if (e.target.type === 'range') S.sliding = true; });
  const unslide = () => { if (S.sliding) { S.sliding = false; setTimeout(render, 50); } };
  window.addEventListener('pointerup', unslide); window.addEventListener('pointercancel', unslide);
  wrap.addEventListener('input', e => {
    const t = e.target, ds = t.dataset, c = S.D;
    if (ds.man != null) {
      const i = +ds.man; S.manualDraft = S.manualDraft || (st().groups || []).slice();
      S.manualDraft[i] = +t.value * 10; $(`mv${i}`).textContent = `${t.value}%`;
      clearTimeout(S.manualTimer);
      S.manualTimer = setTimeout(() => {
        const lv = S.manualDraft.map(v => v / 10);
        S.manualTimer = null;
        run(() => api.call('set_levels', { levels: lv })).then(() => setTimeout(() => { if (!S.manualTimer) S.manualDraft = null; }, 1500));
      }, 350);
      return;
    }
    if (ds.int != null) { c.intensity = +t.value; (c.aqs || []).forEach(aq => { if ('intensity' in aq && c.expert) aq.intensity = +t.value; }); $('intVal').textContent = `${t.value}%`; renderHeader(); return; }
    if (ds.cfg && t.type === 'range') { c[ds.cfg] = +t.value; const o = root.querySelector(`[data-out="${ds.cfg}"]`); if (o) o.textContent = ds.cfg === 'floor' ? `${t.value}%` : `${t.value} s`; renderHeader(); return; }
    if (ds.pic != null && ds.g != null) { c.photos[+ds.pic].lvl[+ds.g] = +t.value * 10; t.nextElementSibling.textContent = `${t.value}%`; renderHeader(); return; }
    if (ds.wifi) { S.wifi[ds.wifi] = t.value; const b = root.querySelector('[data-wifi-join]'); if (b) { b.disabled = !S.wifi.ssid; delete b.dataset.sure; b.textContent = 'Join network'; } return; }
    if (t.hasAttribute('data-reset')) { S.confirmReset = t.value.trim(); root.querySelector('[data-reset-go]').disabled = S.confirmReset !== 'ERASE'; return; }
    if (ds.gName != null) { c.groups[+ds.gName].name = t.value; renderHeader(); return; }
    if (ds.pic != null && ds.k === 'name') { c.photos[+ds.pic].name = t.value; renderHeader(); return; }
    if (ds.j != null && ds.k === 'name') { setJName(c, +ds.j, t.value); renderHeader(); return; }
  });
  wrap.addEventListener('change', e => {
    const t = e.target, ds = t.dataset, c = S.D;
    if (ds.rt != null) { // move a time row: every curve with a point there
      const t0 = +ds.rt, [h, m] = t.value.split(':').map(Number); if (isNaN(h)) return render(true);
      const t1 = h * 60 + m;
      if (t1 !== t0) {
        if (c.groups.some(G => G.points.some(q => q[0] === t0) && G.points.some(q => q[0] === t1))) { toast('There is already a point at that time'); return render(true); }
        c.groups.forEach(G => { const q = G.points.find(x => x[0] === t0); if (q) q[0] = t1; G.points.sort((x, y) => x[0] - y[0]); });
        S.selT = t1;
      }
      render(true); return;
    }
    if (ds.rv != null) { // a level in a time row
      const t0 = +ds.rv, G = c.groups[+ds.g], v = clamp(Math.round(+t.value * 10), 0, FULL), q = G.points.find(x => x[0] === t0);
      if (q) q[1] = v;
      else if (G.points.length >= MAX_POINTS) { toast(`${G.name} already has ${MAX_POINTS} points`); return render(true); }
      else { G.points.push([t0, v]); G.points.sort((x, y) => x[0] - y[0]); }
      S.selT = t0; render(true); return;
    }
    if (ds.accl) {
      if (ds.accl === 'start') c.accl.start = t.value ? Math.floor(new Date(t.value + 'T00:00').getTime() / 1000) : nowEpoch();
      else c.accl[ds.accl] = clamp(Math.round(+t.value), ds.accl === 'days' ? 1 : 10, ds.accl === 'days' ? 120 : 100);
      syncAqs(); render(true); return;
    }
    if (ds.cfg === 'tz') { c.tz = t.value; render(true); return; }
    if (ds.cfg === 'costMils') { c.costMils = Math.round(clamp(+t.value, 0, 5) * 1000); render(true); return; }
    if (ds.j != null) {
      const J = c.jacks[+ds.j], sd = +ds.s;
      if (ds.k === 'fixture') {
        J.fixture = t.value; const F = FIXTURES[t.value];
        J.watts = productWatts(t.value, J.len);
        if (t.value === 'none') J.ch.forEach(k => { k.group = -1; });
        else {
          if (J.ch[0].group < 0 || J.ch[0].group >= c.groups.length) J.ch[0].group = c.groups.length ? 0 : -1;
          if (F.sides === 2 && (J.ch[1].group < 0 || J.ch[1].group >= c.groups.length)) J.ch[1].group = c.groups.length > 1 ? 1 : J.ch[0].group;
          if (F.sides === 1) J.ch[1].group = -1;
        }
      } else if (ds.k === 'len') { J.len = +t.value; J.watts = productWatts(J.fixture, J.len); }
      else if (ds.k === 'group') J.ch[sd].group = +t.value;
      else if (ds.k === 'trim') J.ch[sd].trim = clamp(Math.round(+t.value), 0, 100);
      else if (ds.k === 'cal') J.ch[sd].cal = clamp(Math.round(+t.value), 80, 120);
      else if (ds.k === 'watts') { J.watts = (J.watts || [0, 0]).slice(); J.watts[sd] = clamp(Math.round(+t.value), 0, 1000); }
      render(true); return;
    }
    if (t.hasAttribute('data-restore')) { const f = t.files && t.files[0]; if (f) restoreFile(f); t.value = ''; return; }
    if (t.hasAttribute('data-ota-url')) { control('firmware', { server_url: t.value.trim() }, 'Update server saved'); return; }
    if (ds.cfg || ds.int != null || ds.pic != null || ds.gName != null) render(true);
  });

  function download() {
    const blob = new Blob([JSON.stringify(S.C, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `${S.data.title}-settings-${new Date().toISOString().slice(0, 10)}.json`;
    root.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function restoreFile(f) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const cfg = JSON.parse(r.result);
        if (!Array.isArray(cfg.groups) || !Array.isArray(cfg.jacks) || cfg.jacks.length !== 4) throw new Error('This is not a Quanta settings file');
        S.D = cfg; S.restore = f.name; S.baseGen = st().cfgGen; S.selG = 0; S.selP = -1; render();
        toast('Loaded. Review, then Send to controller.');
      } catch (e) { toast(`Can't use that file: ${e.message}`); }
    };
    r.readAsText(f);
  }

  /* ---------- render ---------- */
  function render(force) {
    if (!S.data) return;
    const ae = root.activeElement, keep = ae && ae.matches('input[type=text],input:not([type]),input[type=number],input[type=password],input[type=time],input[type=date],select');
    renderHeader();
    if (S.drag || S.sliding) return;
    const f = { now: renderNow, schedule: renderSchedule, seasons: renderSeasons, outputs: renderOutputs, pictures: renderPictures, health: renderHealth, settings: renderSettings, setup: renderSetup }[S.tab];
    if (!force && keep && S.rendered[S.tab] && root.getElementById(`p-${S.tab}`).contains(ae)) return; // don't yank a field from under the user
    f(); S.rendered[S.tab] = true;
  }

  function setData(d) {
    S.data = d;
    if (d.server_epoch) S.skew = d.server_epoch - Math.floor(Date.now() / 1000);
    const C = d.config;
    if (!S.C || !dirty()) { S.C = clone(C); S.D = clone(C); S.baseGen = d.state.cfgGen; }
    else { S.C = clone(C); }
    $('msg').innerHTML = d.available ? '' : `<div class="errbox">Home Assistant can't reach the controller at ${esc(d.host)} right now. Showing the last values it sent.</div>`;
    render();
  }
  function setError(text) {
    $('msg').innerHTML = `<div class="errbox">${esc(text)}</div>`;
    if (!S.data) TABS.forEach(([k]) => { $(`p-${k}`).innerHTML = ''; });
  }
  function choose(list, pick) {
    $('msg').innerHTML = `<div class="box pick"><h2>Which controller?</h2>${list.map(l => `<button class="btn" data-pick="${esc(l.entry_id)}">${esc(l.title)} <span class="muted">${esc(l.host)}</span></button>`).join('')}</div>`;
    $('msg').querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { $('msg').innerHTML = ''; pick(b.dataset.pick); }));
  }

  const ro = new ResizeObserver(() => { if (S.data && !S.drag && (S.tab === 'now' || S.tab === 'schedule')) render(); });
  ro.observe(wrap);
  const tick = setInterval(() => { if (S.data) renderHeader(); }, 1000);
  return { setData, setError, choose, destroy() { clearInterval(tick); ro.disconnect(); window.removeEventListener('pointerup', unslide); window.removeEventListener('pointercancel', unslide); } };
}

function loadPick() { try { return localStorage.getItem(PICK_KEY) || null; } catch (e) { return null; } }
function savePick(v) { try { if (v) localStorage.setItem(PICK_KEY, v); else localStorage.removeItem(PICK_KEY); } catch (e) { /* storage blocked */ } }

class QuantaStudioCard extends HTMLElement {
  setConfig(config) {
    const c = config || {};
    if (c.entry_id != null && typeof c.entry_id !== 'string') throw new Error('entry_id must be text, the controller\'s config entry ID.');
    if (c.controller != null && typeof c.controller !== 'string') throw new Error('controller must be the controller\'s name or address as shown in Devices & services.');
    const changed = this._config && (this._config.entry_id !== c.entry_id || this._config.controller !== c.controller);
    this._config = c;
    if (changed && this._studio) { this._entry = null; this._fetch(); }
  }
  set hass(hass) { const first = !this._hass; this._hass = hass; if (first) this._init(); }
  get hass() { return this._hass; }
  getCardSize() { return 16; }
  getGridOptions() { return { columns: 'full', min_columns: 12 }; }
  static getStubConfig() { return {}; }
  connectedCallback() { if (this._studio && !this._poll) { this._fetch(); this._startPoll(); } }
  disconnectedCallback() { clearInterval(this._poll); this._poll = null; }
  _configured() { return !!(this._config && (this._config.entry_id || this._config.controller)); }
  _init() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    try {
      root.innerHTML = `<style>${STYLE}</style>${MARKUP}`;
      const api = {
        call: (service, data = {}, response = false) => {
          const d = { ...data, ...(this._entry ? { entry_id: this._entry } : {}) };
          if (response) return this._hass.callWS({ type: 'call_service', domain: 'quanta', service, service_data: d, return_response: true });
          return this._hass.callService('quanta', service, d);
        },
        callEntity: async (domain, service, suffix, data) => {
          const ents = Object.values(this._hass.entities || {}).filter(e => e.platform === 'quanta' && e.entity_id.startsWith(domain + '.') && e.entity_id.endsWith('_' + suffix));
          const dev = this._entry && Object.values(this._hass.devices || {}).find(dv => (dv.config_entries || []).includes(this._entry));
          const ent = ents.find(e => !dev || e.device_id === dev.id) || ents[0];
          if (ent) return this._hass.callService(domain, service, { entity_id: ent.entity_id, ...data });
        },
        refresh: () => this._fetch(),
        canSwitch: () => !this._configured(),
        switchCtl: () => { savePick(null); this._entry = null; this._fetch(); },
      };
      this._studio = createStudio(root, api);
    } catch (e) {
      console.error(`${TAG} failed to start`, e);
      root.innerHTML = `<ha-card><div style="padding:16px;color:#cf3f32">Sentinel Studio could not start: ${String((e && e.message) || e).replace(/</g, '&lt;')}. Please report this with the browser console log.</div></ha-card>`;
      return;
    }
    this._fetch(); this._startPoll();
  }
  _startPoll() { clearInterval(this._poll); this._poll = setInterval(() => this._fetch(), 5000); }
  async _fetch() {
    if (!this._studio || this._picking || this._busy) return;
    const msg = { type: 'quanta/data' }, cfg = this._config || {}, picked = this._configured() ? null : loadPick();
    if (cfg.entry_id) msg.entry_id = cfg.entry_id;
    else if (cfg.controller) msg.controller = String(cfg.controller);
    else if (this._entry || picked) msg.entry_id = this._entry || picked;
    let d;
    this._busy = true;
    try {
      d = await this._hass.callWS(msg);
    } catch (e) {
      this._busy = false;
      const code = e && e.code;
      if (code === 'choose' || (code === 'not_found' && !this._configured() && msg.entry_id)) {
        savePick(null); this._entry = null; return this._choose();
      }
      this._studio.setError((e && e.message) || 'Could not read the Quanta integration.');
      return;
    }
    this._busy = false;
    this._entry = d.entry_id;
    try { this._studio.setData(d); } catch (e) {
      console.error(`${TAG} could not show data from the controller`, e, d);
      this._studio.setError(`Could not show this controller's data (${(e && e.message) || e}). Its firmware may not be supported yet.`);
    }
  }
  async _choose() {
    this._picking = true;
    try {
      const r = await this._hass.callWS({ type: 'quanta/list' });
      this._studio.choose(r.controllers, eid => { savePick(eid); this._entry = eid; this._picking = false; this._fetch(); });
    } catch (e) {
      this._picking = false;
      this._studio.setError((e && e.message) || 'Could not list Quanta controllers.');
    }
  }
}
if (!customElements.get('quanta-studio-card')) {
  customElements.define('quanta-studio-card', QuantaStudioCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: 'quanta-studio-card', name: 'Sentinel Studio for Quanta', description: 'Schedules, seasons, lights, pictures and live levels for a Quanta Lights controller.' });
  QuantaStudioCard.version = CARD_VERSION;
  console.info(`%c ${TAG} %c ${CARD_VERSION} `, 'background:#0b6e99;color:#fff;font-weight:700', '');
} else if (customElements.get('quanta-studio-card').version !== CARD_VERSION) {
  console.warn(`${TAG} ${CARD_VERSION} is installed, but version ${customElements.get('quanta-studio-card').version || 'unknown (older)'} loaded first. Remove any hand-added quanta-studio-card.js resource and refresh.`);
}
