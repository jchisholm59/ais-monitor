'use strict';
// AIS monitor: keeps a live table of vessels from an aisstream.io-style AIS websocket feed (Open Waters, free token;
// aisstream.io itself until it shuts down on 31 December 2026) for an area, and serves the ones closest to a chosen
// location, classified (military, government, commercial, service, fishing, private…), to the Home Assistant Ships
// card. The key stays here.
// No dependencies (Node 22's built-in WebSocket). Vessel details and last positions persist in data/.

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch (e) {}

const env = (k, d = '') => (process.env[k] ?? '').trim() || d;
// Addresses typed without a scheme ("192.168.1.20", "host.local:8080") get http:// (https:// for ntfy, whose
// public server needs it), so they work either way.
const envUrl = (k, d = '', scheme = 'http') => {
  const v = env(k, d);
  return v && !/^[a-z][a-z\d+.-]*:\/\//i.test(v) ? `${scheme}://${v}` : v;
};
const num = (k, d) => (env(k) !== '' && Number.isFinite(Number(env(k))) ? Number(env(k)) : d);
const PORT = num('PORT', 7110);
// The AIS feed. Open Waters (openwaters.io/ais) serves aisstream.io's wire format at /v0/stream, so the two share
// this code. AIS_KEY is an Open Waters token (ak1…); an older AISSTREAM_KEY still works and, unless AIS_URL says
// otherwise, keeps using aisstream.io until its shutdown (an aisstream key can't open an Open Waters stream).
const KEY = env('AIS_KEY', env('AISSTREAM_KEY'));
const OPENWATERS_URL = 'wss://ais.openwaters.io/v0/stream', AISSTREAM_URL = 'wss://stream.aisstream.io/v0/stream';
const AIS_URL = env('AIS_URL') || (!env('AIS_KEY') && env('AISSTREAM_KEY') && !/^ak1/i.test(KEY) ? AISSTREAM_URL : OPENWATERS_URL);
const PROVIDER = /openwaters\.io/.test(AIS_URL) ? 'Open Waters' : /aisstream\.io/.test(AIS_URL) ? 'aisstream.io' : new URL(AIS_URL).hostname;
const AISSTREAM_GONE = Date.parse('2027-01-01T00:00:00Z');
const USER_AGENT = `ais-monitor/${require('./package.json').version} (+https://github.com/jchisholm59/ais-monitor)`;
const AREA = { lat: num('AREA_LAT', NaN), lon: num('AREA_LON', NaN), radius: num('AREA_RADIUS_NM', 100) };
// Quick-pick locations for the card: "Name:lat,lon;Name:lat,lon". The first is the default.
const LOCATIONS = env('LOCATIONS')
  .split(';')
  .map((s) => /^\s*([^:]+):\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(s))
  .filter(Boolean)
  .map((m) => ({ name: m[1].trim(), lat: Number(m[2]), lon: Number(m[3]) }));
if (!LOCATIONS.length && Number.isFinite(AREA.lat)) LOCATIONS.push({ name: env('AREA_NAME', 'Area centre'), lat: AREA.lat, lon: AREA.lon });
// What to receive: a box around each location (LOCATION_RADIUS_NM), plus the wider AREA if set. One connection.
// Locations edited from the card are saved in DATA_DIR/locations.json and replace the .env list from then on. (They
// used to be saved in ./data whatever DATA_DIR said, which fails in the HA add-on: an older file there is still read
// once if DATA_DIR has none yet.)
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data'); // the HA add-on sets /data/store
fs.mkdirSync(DATA_DIR, { recursive: true });
const LOCATIONS_FILE = path.join(DATA_DIR, 'locations.json');
for (const f of [LOCATIONS_FILE, path.join(__dirname, 'data', 'locations.json')]) {
  try {
    const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (Array.isArray(saved) && saved.length) {
      LOCATIONS.splice(0, LOCATIONS.length, ...saved);
      break;
    }
  } catch (e) {}
}
const LOCATION_RADIUS = num('LOCATION_RADIUS_NM', 40);
// WORLDWIDE=true: receive every vessel the feed has (~135 messages/s, ~6.5 GB/day); the locations still serve the
// card's location list and the harbour alerts. An Open Waters personal token is limited to 400 square degrees and
// refuses the world box: then this falls back to the locations' boxes (worldDenied) and says so in the status.
const WORLDWIDE = /^(1|true|yes)$/i.test(env('WORLDWIDE'));
let worldDenied = false;
const worldwide = () => WORLDWIDE && !worldDenied;
const AREAS = [];
function computeAreas() {
  AREAS.splice(0, AREAS.length, ...(Number.isFinite(AREA.lat) ? [AREA] : []), ...LOCATIONS.map((l) => ({ lat: l.lat, lon: l.lon, radius: LOCATION_RADIUS })));
}
computeAreas();
const CLOSEST = num('CLOSEST', 50);
const HA_WEBHOOK = envUrl('HA_WEBHOOK');
// ntfy (https://ntfy.sh, or your own ntfy server): phone alerts without Home Assistant. NTFY_URL is the topic URL,
// e.g. https://ntfy.sh/my-ships-7f3k; NTFY_TOKEN only for a protected server or topic. Either or both can be set.
const NTFY_URL = envUrl('NTFY_URL', '', 'https');
const NTFY_TOKEN = env('NTFY_TOKEN');
const DASHBOARD_URL = envUrl('DASHBOARD_URL'); // where tapping an ntfy alert goes, e.g. http://granite:7110/
// Email (Gmail with an app password, or another SMTP server on port 465): see mail.js.
const MAIL = require('./mail')({ user: env('GMAIL_USER'), pass: env('GMAIL_PASSWORD'), to: env('GMAIL_RECIPIENT'), senderName: env('GMAIL_SENDER_NAME', 'ais-monitor'), host: env('SMTP_HOST', 'smtp.gmail.com'), port: num('SMTP_PORT', 465) });
// The routes an alert can go out by, and which of them are set up.
const ROUTES = { webhook: !!HA_WEBHOOK, ntfy: !!NTFY_URL, gmail: MAIL.ready };
const AUTH = require('./auth')(env('ADMIN_PASSWORD'), 'ais-monitor', env('ADMIN_TRUSTED_IPS')); // guests can look, only the owner can change
const CESIUM_TOKEN = env('CESIUM_TOKEN'); // the Bridge tab's token for everyone using the dashboard (and guests)
// Listen (Pi-SDR audio) for the dashboard and the add-on panel, from .env: SDR_URL, and SDR_CHANNELS as
// "Name:MHz;Name:MHz" (":noscan" after one leaves it out of Scan), e.g. "Ch 16:156.8;Ch 12:156.6;WX 21B:161.65:noscan".
// Blank channels: Ch 16:156.8;Ch 13:156.65;Ch 12:156.6;Ch 14:156.7. An `sdr` in card.json (the add-on's
// card_options) wins, for more (e.g. a channel's `area`).
const SDR_DEFAULT_CHANNELS = 'Ch 16:156.8;Ch 13:156.65;Ch 12:156.6;Ch 14:156.7';
const SDR = (() => {
  const url = envUrl('SDR_URL');
  const channels = (env('SDR_CHANNELS') || SDR_DEFAULT_CHANNELS).split(';')
    .map((s) => /^\s*([^:]+?)\s*:\s*(\d+(?:\.\d+)?)\s*(:\s*noscan\s*)?$/i.exec(s))
    .filter((m) => m && Number(m[2]) >= 1 && Number(m[2]) <= 2000)
    .map((m) => ({ name: m[1].slice(0, 20), freq: Number(m[2]), ...(m[3] ? { scan: false } : {}) }));
  if (!url) return null;
  // No channels: the Listen panel says how to add them.
  if (!channels.length) return log('SDR_URL is set but SDR_CHANNELS has no channels ("Name:MHz;..."): the Listen panel shows how to add them'), { url, channels: [] };
  const f = channels.map((c) => c.freq);
  if (Math.max(...f) - Math.min(...f) > 6) log('SDR_CHANNELS spans more than 6 MHz: the Pi-SDR can only watch channels within about 6 MHz of each other');
  return { url, channels };
})();

const VESSELS_FILE = path.join(DATA_DIR, 'vessels.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');
const NM = 3440.065;
const RAD = Math.PI / 180;
const KEEP_POSITION_MS = 3 * 3600_000; // drop vessels not heard for 3 h from the live list
const KEEP_STATIC_MS = 30 * 86400_000; // remember names/types for 30 days
const TRACK_MS = 2 * 3600_000;

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}
function readJson(file, dflt) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return dflt;
  }
}
function writeJson(file, obj) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(obj));
  fs.renameSync(file + '.tmp', file);
}
function dist(a1, o1, a2, o2) {
  const dA = (a2 - a1) * RAD, dO = (o2 - o1) * RAD;
  const h = Math.sin(dA / 2) ** 2 + Math.cos(a1 * RAD) * Math.cos(a2 * RAD) * Math.sin(dO / 2) ** 2;
  return 2 * NM * Math.asin(Math.min(1, Math.sqrt(h)));
}
function bearing(a1, o1, a2, o2) {
  const y = Math.sin((o2 - o1) * RAD) * Math.cos(a2 * RAD);
  const x = Math.cos(a1 * RAD) * Math.sin(a2 * RAD) - Math.sin(a1 * RAD) * Math.cos(a2 * RAD) * Math.cos((o2 - o1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const clean = (s) => String(s ?? '').replace(/@+$/, '').replace(/\s+/g, ' ').trim();

// ---- classification ------------------------------------------------------

// AIS ship type (0-99) -> description.
function typeLabel(t) {
  if (t >= 20 && t <= 29) return 'Wing in ground';
  if (t >= 40 && t <= 49) return 'High-speed craft';
  if (t >= 60 && t <= 69) return 'Passenger';
  if (t >= 70 && t <= 79) return 'Cargo';
  if (t >= 80 && t <= 89) return 'Tanker';
  if (t >= 90 && t <= 99) return 'Other';
  return {
    30: 'Fishing', 31: 'Towing', 32: 'Towing (large)', 33: 'Dredging / underwater ops', 34: 'Diving ops', 35: 'Military ops',
    36: 'Sailing', 37: 'Pleasure craft', 50: 'Pilot vessel', 51: 'Search and rescue', 52: 'Tug', 53: 'Port tender',
    54: 'Anti-pollution', 55: 'Law enforcement', 58: 'Medical transport', 59: 'Noncombatant',
  }[t] || '';
}
// Navy ship prefixes -> navy.
const NAVIES = [
  [/^(HMCS|CFAV|NCSM)\b/, 'RCN', 'Royal Canadian Navy'], [/^(USS|USNS)\b/, 'USN', 'US Navy'], [/^(HMS|RFA)\b/, 'RN', 'Royal Navy'],
  [/^HNLMS\b/, 'RNLN', 'Royal Netherlands Navy'], [/^HDMS\b/, 'RDN', 'Royal Danish Navy'], [/^FGS\b/, 'GN', 'German Navy'],
  [/^(FS|BSAM)\b/, 'FN', 'French Navy'], [/^ITS\b/, 'ItN', 'Italian Navy'], [/^ESPS\b/, 'SpN', 'Spanish Navy'],
  [/^NRP\b/, 'PoN', 'Portuguese Navy'], [/^KNM\b/, 'RNoN', 'Royal Norwegian Navy'], [/^HMNZS\b/, 'RNZN', 'Royal New Zealand Navy'],
  [/^HMAS\b/, 'RAN', 'Royal Australian Navy'], [/^TCG\b/, 'TN', 'Turkish Navy'], [/^BNS\b/, 'BN', 'Belgian Navy'],
  [/^(ORP)\b/, 'PN', 'Polish Navy'], [/^(HSwMS)\b/, 'SwN', 'Swedish Navy'],
];
const GOV_NAME = /^(CCGS|USCGC|CGS|RCMP|NOAA|DFO|CCG|GC)\b|COAST ?GUARD|POLICE|RCMP|FISHERIES|CUSTOMS|BORDER/;

// -> { cls, sub, navy? }. Classes: mil, gov, com, svc, fish, priv, other, unk.
function classify(v) {
  const name = (v.name || '').toUpperCase(), t = v.type;
  const navy = NAVIES.find(([re]) => re.test(name));
  if (navy || t === 35) return { cls: 'mil', sub: navy ? navy[2] : 'Military', navy: navy ? navy[1] : null };
  if (t === 51 || t === 55 || GOV_NAME.test(name)) return { cls: 'gov', sub: t === 51 ? 'Search and rescue' : t === 55 ? 'Law enforcement' : /COAST ?GUARD|CCGS|USCGC|CGS/.test(name) ? 'Coast Guard' : 'Government' };
  if (t >= 60 && t <= 69) return { cls: 'com', sub: v.length >= 200 ? 'Cruise ship' : 'Passenger / ferry' };
  if ((t >= 70 && t <= 89) || (t >= 40 && t <= 49)) return { cls: 'com', sub: typeLabel(t) };
  if ([31, 32, 33, 34, 50, 52, 53, 54, 56, 57, 58, 59].includes(t)) return { cls: 'svc', sub: typeLabel(t) || 'Service' };
  if (t === 30) return { cls: 'fish', sub: 'Fishing' };
  if (t === 36 || t === 37) return { cls: 'priv', sub: typeLabel(t) };
  if (/\bPILOT\b/.test(name)) return { cls: 'svc', sub: 'Pilot vessel' };
  if (t) return { cls: 'other', sub: typeLabel(t) || `Type ${t}` };
  // Ships send their type every 6 minutes (class B less reliably), so a new arrival has none yet.
  return { cls: 'unk', sub: v.classB ? 'Small craft (class B)' : name ? 'Waiting for details' : '' };
}

// MMSI maritime identification digits -> ISO country (common flags and flags of convenience).
const MID = {
  201: 'AL', 202: 'AD', 203: 'AT', 204: 'PT', 205: 'BE', 206: 'BY', 207: 'BG', 208: 'VA', 209: 'CY', 210: 'CY', 211: 'DE', 212: 'CY',
  213: 'GE', 214: 'MD', 215: 'MT', 216: 'AM', 218: 'DE', 219: 'DK', 220: 'DK', 224: 'ES', 225: 'ES', 226: 'FR', 227: 'FR', 228: 'FR',
  229: 'MT', 230: 'FI', 231: 'FO', 232: 'GB', 233: 'GB', 234: 'GB', 235: 'GB', 236: 'GI', 237: 'GR', 238: 'HR', 239: 'GR', 240: 'GR',
  241: 'GR', 242: 'MA', 243: 'HU', 244: 'NL', 245: 'NL', 246: 'NL', 247: 'IT', 248: 'MT', 249: 'MT', 250: 'IE', 251: 'IS', 252: 'LI',
  253: 'LU', 254: 'MC', 255: 'PT', 256: 'MT', 257: 'NO', 258: 'NO', 259: 'NO', 261: 'PL', 263: 'PT', 264: 'RO', 265: 'SE', 266: 'SE',
  267: 'SK', 268: 'SM', 269: 'CH', 270: 'CZ', 271: 'TR', 272: 'UA', 273: 'RU', 274: 'MK', 275: 'LV', 276: 'EE', 277: 'LT', 278: 'SI',
  279: 'RS', 301: 'AI', 303: 'US', 304: 'AG', 305: 'AG', 306: 'CW', 307: 'AW', 308: 'BS', 309: 'BS', 310: 'BM', 311: 'BS', 312: 'BZ',
  314: 'BB', 316: 'CA', 319: 'KY', 321: 'CR', 323: 'CU', 325: 'DM', 327: 'DO', 329: 'GP', 330: 'GD', 331: 'GL', 332: 'GT', 334: 'HN',
  336: 'HT', 338: 'US', 339: 'JM', 341: 'KN', 343: 'LC', 345: 'MX', 347: 'MQ', 348: 'MS', 350: 'NI', 351: 'PA', 352: 'PA', 353: 'PA',
  354: 'PA', 355: 'PA', 356: 'PA', 357: 'PA', 358: 'PR', 359: 'SV', 361: 'PM', 362: 'TT', 364: 'TC', 366: 'US', 367: 'US', 368: 'US',
  369: 'US', 370: 'PA', 371: 'PA', 372: 'PA', 373: 'PA', 374: 'PA', 375: 'VC', 376: 'VC', 377: 'VC', 378: 'VG', 379: 'VI',
  401: 'AF', 403: 'SA', 405: 'BD', 408: 'BH', 412: 'CN', 413: 'CN', 414: 'CN', 416: 'TW', 417: 'LK', 419: 'IN', 422: 'IR', 425: 'IQ',
  428: 'IL', 431: 'JP', 432: 'JP', 436: 'KZ', 438: 'JO', 440: 'KR', 441: 'KR', 445: 'KP', 447: 'KW', 450: 'LB', 461: 'OM', 463: 'PK',
  466: 'QA', 468: 'SY', 470: 'AE', 471: 'AE', 472: 'TJ', 473: 'YE', 477: 'HK', 501: 'TF', 503: 'AU', 506: 'MM', 508: 'BN', 512: 'NZ',
  514: 'KH', 515: 'KH', 518: 'CK', 520: 'FJ', 525: 'ID', 529: 'KI', 533: 'MY', 536: 'MP', 538: 'MH', 548: 'PH', 553: 'PG', 557: 'SB',
  563: 'SG', 564: 'SG', 565: 'SG', 566: 'SG', 567: 'TH', 570: 'TO', 572: 'TV', 574: 'VN', 576: 'VU', 577: 'VU', 601: 'ZA', 603: 'AO',
  605: 'DZ', 609: 'BI', 612: 'CF', 613: 'CM', 616: 'KM', 619: 'CI', 620: 'KM', 621: 'DJ', 622: 'EG', 624: 'ET', 626: 'GA', 627: 'GH',
  629: 'GM', 630: 'GW', 631: 'GQ', 632: 'GN', 634: 'KE', 636: 'LR', 637: 'LR', 642: 'LY', 645: 'MU', 647: 'MG', 649: 'ML', 650: 'MZ',
  654: 'MR', 655: 'MW', 656: 'NE', 657: 'NG', 659: 'NA', 661: 'RW', 662: 'SD', 663: 'SN', 664: 'SC', 667: 'SL', 668: 'ST', 670: 'TD',
  671: 'TG', 672: 'TN', 674: 'TZ', 675: 'UG', 676: 'CD', 677: 'TZ', 678: 'ZM', 679: 'ZW', 701: 'AR', 710: 'BR', 720: 'BO', 725: 'CL',
  730: 'CO', 735: 'EC', 740: 'FK', 745: 'GF', 750: 'GY', 755: 'PY', 760: 'PE', 765: 'SR', 770: 'UY', 775: 'VE',
};
function flagOf(mmsi) {
  const s = String(mmsi);
  return s.length === 9 && /^[2-7]/.test(s) ? MID[s.slice(0, 3)] || '' : '';
}
// Only ships: MMSIs of base stations (00…), aids to navigation (99…), SAR aircraft (111…), SART/EPIRB (97…) are skipped.
const isShip = (mmsi) => /^[2-7]\d{8}$/.test(String(mmsi));

// ---- vessel table ----------------------------------------------------------

const vessels = new Map(); // mmsi -> vessel
for (const v of readJson(VESSELS_FILE, [])) if (Date.now() - (v.staticAt || v.posAt || 0) < KEEP_STATIC_MS) vessels.set(v.mmsi, { ...v, track: v.track || [] });
let stats = { connected: false, since: 0, messages: 0, lastMsg: 0, error: null, reconnects: 0 };
// The Port tab: port calls at the home port (port.js).
const port = require('./port')({
  dataDir: DATA_DIR, env, num, log, readJson, writeJson, dist, classify, typeLabel, flagOf, vessels, locations: () => LOCATIONS,
  ua: { 'User-Agent': 'ais-monitor (https://github.com/jchisholm59/ais-monitor)' },
});

function vessel(mmsi) {
  let v = vessels.get(mmsi);
  if (!v) vessels.set(mmsi, (v = { mmsi, track: [] }));
  return v;
}
// AIS dimensions are the GPS antenna's distances to the bow (A), stern (B), port (C) and starboard (D). Their sums are
// the length and beam; the parts themselves (`ant`) say where on the hull the reported position is, so the 3D views
// can put the hull around it rather than centred on it (the antenna is usually on the bridge, often near the stern).
function setDims(v, d) {
  if (!d) return;
  const L = (d.A || 0) + (d.B || 0), B = (d.C || 0) + (d.D || 0);
  if (L > 0 && L < 500) v.length = L;
  if (B > 0 && B < 80) v.beam = B;
  if (L > 0 && L < 500 && d.A > 0 && d.B > 0) v.ant = [d.A, d.B, B > 0 && B < 80 ? d.C || 0 : 0, B > 0 && B < 80 ? d.D || 0 : 0];
}
function setName(v, n) {
  n = clean(n);
  if (n) v.name = n;
}

function onPosition(v, p, meta) {
  const lat = p.Latitude, lon = p.Longitude;
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return;
  const now = Date.now();
  v.lat = lat;
  v.lon = lon;
  v.sog = p.Sog >= 102.2 ? null : p.Sog;
  v.cog = p.Cog >= 360 ? null : p.Cog;
  v.hdg = p.TrueHeading === 511 ? null : p.TrueHeading;
  if (p.NavigationalStatus !== undefined) v.status = p.NavigationalStatus;
  v.posAt = now;
  if (meta?.ShipName) setName(v, meta.ShipName);
  // Track: a point when it has moved ~50 m, or every 5 min.
  const last = v.track[v.track.length - 1];
  // A point every 2 min or 1 nm (at 135 messages/s worldwide, every report would be far too many), 60 at most.
  if (!last || now - last[0] > 120_000 || (now - last[0] > 20_000 && dist(last[1], last[2], lat, lon) > 1)) {
    v.track.push([now, lat, lon, v.sog]);
    if (v.track.length > 60) v.track.shift();
  }
  while (v.track.length && now - v.track[0][0] > TRACK_MS) v.track.shift();
  checkHarbours(v);
  port.onPosition(v, now);
}

function onMessage(m) {
  stats.messages++;
  stats.lastMsg = Date.now();
  const type = m.MessageType, body = m.Message?.[type], meta = m.MetaData || {};
  const mmsi = meta.MMSI || body?.UserID;
  if (!body || !isShip(mmsi)) return;
  const v = vessel(mmsi);
  switch (type) {
    // Class A or B from the latest position report: some class A transponders also send class B static data (type
    // 24), which used to mark big ships like ZUIDERDAM as class B for good.
    case 'PositionReport':
      v.classB = false;
      return onPosition(v, body, meta);
    case 'StandardClassBPositionReport':
      v.classB = true;
      return onPosition(v, body, meta);
    case 'ExtendedClassBPositionReport':
      v.classB = true;
      setName(v, body.Name);
      if (body.Type) v.type = body.Type;
      setDims(v, body.Dimension);
      v.staticAt = Date.now();
      return onPosition(v, body, meta);
    case 'ShipStaticData': {
      setName(v, body.Name);
      if (body.Type) v.type = body.Type;
      const cs = clean(body.CallSign);
      if (cs) v.callsign = cs;
      if (body.ImoNumber) v.imo = body.ImoNumber;
      setDims(v, body.Dimension);
      if (body.MaximumStaticDraught) v.draught = body.MaximumStaticDraught;
      // The destination before this one (where it came from, for the Port tab), kept when it changes.
      const dest = clean(body.Destination);
      if (dest && v.dest && dest.replace(/\s+/g, '') !== v.dest.replace(/\s+/g, '')) {
        v.prevDest = v.dest;
        v.dest = dest;
        port.onDest(v);
      } else v.dest = dest || v.dest;
      const e = body.Eta || {};
      v.eta = e.Month && e.Day && e.Hour < 24 && e.Minute < 60 ? { m: e.Month, d: e.Day, h: e.Hour, min: e.Minute } : null;
      v.staticAt = Date.now();
      return;
    }
    case 'StaticDataReport': {
      if (body.ReportA?.Valid) setName(v, body.ReportA.Name);
      if (body.ReportB?.Valid) {
        if (body.ReportB.ShipType) v.type = body.ReportB.ShipType;
        const cs = clean(body.ReportB.CallSign);
        if (cs) v.callsign = cs;
        setDims(v, body.ReportB.Dimension);
      }
      v.staticAt = Date.now();
      return;
    }
  }
}

// ---- AIS feed connection (aisstream.io wire format) ---------------------------

let ws = null, backoff = 5000, connectAt = 0, retryPending = false;
function boxOf(a) {
  const dLat = a.radius / 60, dLon = a.radius / (60 * Math.cos(a.lat * RAD));
  return [[a.lat - dLat, a.lon - dLon], [a.lat + dLat, a.lon + dLon]];
}
// Square degrees the boxes cover (Open Waters' area limit: 400 for a personal token).
const boxArea = (b) => Math.abs(b[1][0] - b[0][0]) * Math.abs(b[1][1] - b[0][1]);
function subscribe() {
  const boxes = worldwide() ? [[[-90, -180], [90, 180]]] : AREAS.map(boxOf);
  if (!worldwide() && PROVIDER === 'Open Waters') {
    const sq = Math.round(boxes.reduce((t, b) => t + boxArea(b), 0));
    if (sq > 400) log(`the areas cover ${sq} square degrees; an Open Waters personal token allows 400 (smaller LOCATION_RADIUS_NM / AREA_RADIUS_NM, or fewer locations)`);
  }
  ws.send(JSON.stringify({ APIKey: KEY, BoundingBoxes: boxes,
    FilterMessageTypes: ['PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport', 'ShipStaticData', 'StaticDataReport'] }));
}

// Add/update (by name), remove, or make default. Not worldwide: resubscribe to the new set of areas.
function editLocations(op, b) {
  const name = String(b.name || '').trim().slice(0, 40);
  const i = LOCATIONS.findIndex((l) => l.name === name);
  if (op === 'add') {
    const lat = Number(b.lat), lon = Number(b.lon);
    if (!name || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Error('name, lat and lon are needed');
    const loc = { name, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
    if (i >= 0) LOCATIONS[i] = loc;
    else if (LOCATIONS.length >= 50) throw new Error('50 locations at most');
    else LOCATIONS.push(loc);
  } else if (op === 'remove' && i >= 0) {
    if (LOCATIONS.length === 1) throw new Error('keep at least one location');
    LOCATIONS.splice(i, 1);
    settings.harbours = settings.harbours.filter((h) => h !== name);
    writeJson(SETTINGS_FILE, settings);
  } else if (op === 'default' && i > 0) {
    LOCATIONS.unshift(...LOCATIONS.splice(i, 1));
  }
  writeJson(LOCATIONS_FILE, LOCATIONS);
  computeAreas();
  if (!worldwide() && ws?.readyState === 1) subscribe();
  return LOCATIONS;
}

function connect() {
  if (!KEY) return (stats.error = 'AIS_KEY is not set in .env (a free token from https://openwaters.io/ais/token/)');
  if (AIS_URL === AISSTREAM_URL && Date.now() >= AISSTREAM_GONE)
    return (stats.error = 'aisstream.io shut down on 31 December 2026: get a free token at https://openwaters.io/ais/token/ and set AIS_KEY in .env');
  if (!AREAS.length && !WORLDWIDE) return (stats.error = 'Set LOCATIONS (or AREA_LAT / AREA_LON, or WORLDWIDE=true) in .env');
  retryPending = false;
  connectAt = Date.now();
  // Open Waters asks every client to name itself (Node's WebSocket takes headers as an extension).
  const sock = (ws = new WebSocket(AIS_URL, { headers: { 'User-Agent': USER_AGENT } }));
  ws.onopen = () => {
    // Must subscribe within 3 s of connecting.
    subscribe();
    Object.assign(stats, { connected: true, since: Date.now(), error: null });
    log(`connected to ${PROVIDER}${worldwide() ? ' (worldwide)' : ''}`);
  };
  ws.onmessage = async (e) => {
    try {
      const m = JSON.parse(typeof e.data === 'string' ? e.data : await e.data.text());
      if (m.error) {
        stats.error = m.error;
        log(`${PROVIDER} error:`, m.error);
        // A key whose area limit is smaller than the world: carry on with the locations' boxes.
        if (WORLDWIDE && !worldDenied && /bounding box/i.test(m.error) && AREAS.length) {
          worldDenied = true;
          log('this key cannot receive the whole world; using the locations\' areas instead (WORLDWIDE ignored)');
        }
        return;
      }
      // Only real data resets the retry delay: a refused key opens fine, then closes (Open Waters: 20 connects/min).
      backoff = 5000;
      if (m.MessageType === 'SubscriptionConfirmation') return;
      onMessage(m);
    } catch (err) {}
  };
  ws.onclose = () => {
    if (sock !== ws) return; // an abandoned socket (see the watchdog below)
    stats.connected = false;
    stats.reconnects++;
    log(`${PROVIDER} closed; reconnecting in ${backoff / 1000} s`);
    retryPending = true;
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 300_000);
  };
  ws.onerror = (e) => {
    stats.error = e?.message || 'websocket error';
  };
}
// The feed sometimes goes quiet without closing; reconnect if nothing for 5 minutes.
// And a failed handshake ("non-101 status code") can end with an error but no close event, so no retry was ever
// scheduled (silent from 15 to 19 October 2026): if a connect attempt hasn't opened within 2 minutes, start another.
setInterval(() => {
  if (stats.connected && Date.now() - stats.lastMsg > 300_000) {
    log('no AIS messages for 5 min; reconnecting');
    try {
      ws.close();
    } catch (e) {}
  } else if (ws && !stats.connected && !retryPending && Date.now() - connectAt > 120_000) {
    log(`connect attempt stuck (${stats.error || 'no answer'}); retrying`);
    const old = ws;
    stats.reconnects++;
    connect();
    try {
      old.close();
    } catch (e) {}
  }
}, 60_000);

function save() {
  const now = Date.now();
  for (const [k, v] of vessels) if (now - Math.max(v.staticAt || 0, v.posAt || 0) > KEEP_STATIC_MS) vessels.delete(k);
  // Names/types for everyone; tracks only near the locations (keeps the file small when worldwide).
  const near = (v) => v.lat !== undefined && LOCATIONS.some((l) => dist(l.lat, l.lon, v.lat, v.lon) < LOCATION_RADIUS * 1.5);
  port.save();
  writeJson(VESSELS_FILE, [...vessels.values()].map(({ track, ...v }) => ({ ...v, track: now - (v.posAt || 0) < KEEP_POSITION_MS && near(v) ? track : [] })));
}

// ---- alerts ----------------------------------------------------------------
// Warships and cruise ships entering a harbour: crossing into ALERT radius around a chosen location after having been
// seen outside it (so ships already in port when the monitor starts never alert). Optionally also leaving: crossing
// back out of the departure circle (its own radius, else the harbour circle's; a quarter of it or half a mile past
// the edge, whichever is less, so one anchored on the edge doesn't flip-flop) after at least 30 minutes inside it;
// ships already in port when the monitor starts count. Watched ships (starred on the card's Vessel tab) alert both ways
// whatever their type and whether or not departures are on. A departure circle smaller than the harbour circle alerts as
// the ship pulls away from its berth instead of once it's out of the harbour. Both carry a photo of the ship.
// Sent by the routes chosen on the card's Alerts tab: Home Assistant's webhook, ntfy and/or email.

const DEFAULT_SETTINGS = {
  warships: true,
  cruise: true,
  coastguard: false,
  departures: false, // also alert when they leave
  radius: num('ALERT_RADIUS_NM', 6), // nm around each harbour location
  departRadius: 0, // nm for departures; 0 = the same as radius
  harbours: LOCATIONS.length ? [LOCATIONS[0].name] : [],
  cooldownHours: 12,
  watch: [], // [{ mmsi, name }]: these ships alert arriving and leaving, whatever their type
  channels: ['webhook', 'ntfy'], // how ship alerts go out (of the routes set up in .env); email is opt-in
  // High / low tide alerts (see checkTides): minutesBefore each chosen event at the chosen Tides tab stations.
  tides: { enabled: false, minutesBefore: 60, events: ['high', 'low'], stations: [], channels: ['webhook', 'ntfy'] }, // stations: [{ id, name }]
};
let settings = { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE, {}) };
settings.tides = { ...DEFAULT_SETTINGS.tides, ...settings.tides };
let alerts = readJson(ALERTS_FILE, []);

function alertKind(v) {
  const k = classify(v);
  const watched = (settings.watch || []).some((w) => w.mmsi === v.mmsi);
  if (k.cls === 'mil' && settings.warships) return { kind: 'warship', k, watched };
  if (k.cls === 'com' && k.sub === 'Cruise ship' && settings.cruise) return { kind: 'cruise', k, watched };
  if (k.cls === 'gov' && k.sub === 'Coast Guard' && settings.coastguard) return { kind: 'coastguard', k, watched };
  if (watched) return { kind: 'watched', k, watched };
  return null;
}

function checkHarbours(v) {
  if (!settings.harbours.length) return;
  v.harb ||= {};
  for (const name of settings.harbours) {
    const h = LOCATIONS.find((l) => l.name === name);
    if (!h) continue;
    const st = (v.harb[name] ||= {});
    const d = dist(h.lat, h.lon, v.lat, v.lon), now = Date.now();
    // Leaving: inside the departure circle for a while, then clearly outside it. A ship first seen inside (already in
    // port at start-up) counts as having stayed.
    const D = settings.departRadius || settings.radius;
    if (d <= D) st.depIn ||= st.seen ? now : now - 3600_000;
    else if (st.depIn && d > D + Math.min(0.5, D / 4)) {
      const stayed = now - st.depIn >= 30 * 60_000;
      st.depIn = null;
      const a = stayed && alertKind(v);
      if (a && (settings.departures || a.watched) && !alerts.some((x) => x.mmsi === v.mmsi && x.harbour === name && x.leaving && now - x.t < 3600_000)) sendAlert(v, a, h, d, true);
    }
    st.seen = true;
    delete st.inSince; // the old single-circle departure state
    if (d > settings.radius) {
      st.out = now;
      st.alerted = false;
      continue;
    }
    // Inside the harbour circle: an arrival if it was outside not long ago.
    if (!st.out || Date.now() - st.out > 6 * 3600_000 || st.alerted) continue; // must have been outside recently
    const a = alertKind(v);
    if (!a) continue; // type may still arrive while it's inside
    st.alerted = true;
    if (alerts.some((x) => x.mmsi === v.mmsi && x.harbour === name && Date.now() - x.t < settings.cooldownHours * 3600_000)) continue;
    sendAlert(v, a, h, d);
  }
}

const FLAGNAME = (() => {
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    return (cc) => (cc ? dn.of(cc) : '');
  } catch (e) {
    return (cc) => cc;
  }
})();

// A photo of the ship, for the card's Vessel tab and Bridge / Follow views (/api/photo/<mmsi>) and the alerts.
// Commons thumbnail, 800 px; how it's found is with shipPhoto() below.
const PHOTOS_FILE = path.join(DATA_DIR, 'photos.json');
let photos = readJson(PHOTOS_FILE, {}); // mmsi -> {v: 2, url, full, page, file, credit, license, date, t}
const UA = { 'User-Agent': 'ais-monitor (https://github.com/jchisholm59/ais-monitor)' };

// Place search for "Manage locations": Photon (OpenStreetMap, made for search-as-you-type), else OpenStreetMap's
// Nominatim when Photon is down. Nominatim asks for an identifying User-Agent, at most one request a second and
// caching, hence through here rather than from the browser. Results cached for a day.
const placeCache = new Map();
let nominatimAt = 0, photonDownUntil = 0;
async function fetchJson(url, ms) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: UA, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(to);
  }
}
async function placeSearch(q, acceptLang) {
  q = q.trim().slice(0, 100);
  if (q.length < 3) return [];
  const lang = (String(acceptLang || 'en').split(',')[0].trim().match(/^[a-z]{2,3}/i) || ['en'])[0].toLowerCase();
  const key = `${lang}|${q.toLowerCase()}`, hit = placeCache.get(key);
  if (hit && Date.now() - hit.t < 86400_000) return hit.r;
  let r = null;
  try {
    if (Date.now() < photonDownUntil) throw new Error('Photon down');
    // Photon's languages: en, de, fr (others get local names).
    const d = await fetchJson(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8${['de', 'fr'].includes(lang) ? `&lang=${lang}` : ''}`, 4000)
      .catch((e) => ((photonDownUntil = Date.now() + 600_000), Promise.reject(e))); // skip it for 10 minutes
    r = (d.features || []).map((f) => {
      const p = f.properties || {};
      return { name: p.name || q, where: [p.city, p.state, p.country].filter((x) => x && x !== p.name).join(', '), kind: p.osm_value || '', lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    });
  } catch (e) {
    const wait = nominatimAt + 1100 - Date.now();
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    nominatimAt = Date.now();
    try {
      const d = await fetchJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=8&addressdetails=1&accept-language=${lang}`, 6000);
      r = (d || []).map((x) => {
        const a = x.address || {}, name = x.name || String(x.display_name || q).split(',')[0];
        return { name, where: [a.city || a.town || a.village, a.state, a.country].filter((y) => y && y !== name).join(', '), kind: x.type || '', lat: +x.lat, lon: +x.lon };
      });
    } catch (e2) {
      log('place search failed:', e.message, '/', e2.message);
      return { error: 'place search unavailable' };
    }
  }
  placeCache.set(key, { t: Date.now(), r });
  if (placeCache.size > 500) placeCache.delete(placeCache.keys().next().value);
  return r;
}
async function wdJson(url) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: UA, signal: ctl.signal });
    return r.ok ? await r.json() : null;
  } finally {
    clearTimeout(to);
  }
}
// The lookup, best first: the photo Wikidata gives the ship's item (P18, chosen by its editors), found by IMO number
// (P458) or MMSI (P587); else the newest landscape photo in Wikimedia Commons' "IMO <n>" category (or the item's
// Commons category, P373), which spotters fill for many merchant ships that have no Wikidata photo (the files sit in a
// subcategory named after the ship); else a Wikidata item found by name when it's described as a ship. With its
// credit and licence (Commons photos are CC BY / BY-SA or free: the card shows both). Cached: a find for 30 days,
// nothing found for 7, a failed lookup (network) for an hour.
const WD = 'https://www.wikidata.org/w/api.php?format=json&';
const COMMONS = 'https://commons.wikimedia.org/w/api.php?format=json&';
const IMAGE = /\.(jpe?g|png|webp)$/i;
const isImo = (n) => Number.isInteger(n) && n >= 1000000 && n <= 9999999;
const plain = (html) => String(html || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
async function commonsFiles(cat, depth = 1) {
  const m = (await wdJson(`${COMMONS}action=query&list=categorymembers&cmtype=file|subcat&cmlimit=50&cmtitle=${encodeURIComponent(cat)}`))?.query?.categorymembers || [];
  const files = m.filter((x) => x.ns === 6 && IMAGE.test(x.title)).map((x) => x.title);
  if (files.length || !depth) return files;
  for (const sub of m.filter((x) => x.ns === 14).slice(0, 3)) {
    const f = await commonsFiles(sub.title, depth - 1);
    if (f.length) return f;
  }
  return [];
}
// Commons file details for up to 20 titles; picks the newest landscape one (the ship as it looks now; portrait shots
// are mostly details), else the first.
async function commonsPick(titles) {
  const d = await wdJson(`${COMMONS}action=query&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=800&titles=${encodeURIComponent(titles.slice(0, 20).join('|'))}`);
  const pages = Object.values(d?.query?.pages || {}).filter((pg) => pg.imageinfo?.[0]?.thumburl);
  if (!pages.length) return null;
  // Commons dates come as "2022-01-20 10:15", "Taken on 2018-08-26", "Autumn 2005"...: the date (or year) in them.
  const date = (ii) => (plain(ii.extmetadata?.DateTimeOriginal?.value || ii.extmetadata?.DateTime?.value).match(/\d{4}(-\d\d-\d\d)?/) || [''])[0];
  const score = (pg) => {
    const ii = pg.imageinfo[0];
    return (ii.width >= ii.height ? 'b' : 'a') + date(ii);
  };
  const pg = pages.sort((a, b) => (score(b) > score(a) ? 1 : score(b) < score(a) ? -1 : titles.indexOf(a.title) - titles.indexOf(b.title)))[0];
  const ii = pg.imageinfo[0], md = ii.extmetadata || {};
  return {
    url: ii.thumburl, full: ii.url, page: ii.descriptionurl, file: pg.title.replace(/^File:/, '').replace(IMAGE, ''),
    credit: plain(md.Artist?.value).slice(0, 100), license: plain(md.LicenseShortName?.value), date: date(ii),
  };
}
const photoLookups = new Map(); // mmsi -> promise, so the card and an alert don't look the same ship up twice at once
async function shipPhoto(v) {
  const c = photos[v.mmsi];
  if (c?.v === 2 && Date.now() - c.t < (c.err ? 3600_000 : (c.url ? 30 : 7) * 86400_000)) return c.url ? c : null;
  if (photoLookups.has(v.mmsi)) return photoLookups.get(v.mmsi);
  const run = (async () => {
    let photo = null, err = false;
    try {
      const byClaim = async (claim) => (await wdJson(`${WD}action=query&list=search&srlimit=1&srsearch=${encodeURIComponent('haswbstatement:' + claim)}`))?.query?.search?.[0]?.title;
      const imo = isImo(v.imo) ? v.imo : null;
      let q = (imo && (await byClaim(`P458=${imo}`))) || (await byClaim(`P587=${v.mmsi}`));
      const claims = async (item) => (await wdJson(`${WD}action=wbgetclaims&entity=${item}`))?.claims || {};
      let cl = q ? await claims(q) : {};
      const p18 = () => cl.P18?.[0]?.mainsnak?.datavalue?.value;
      if (p18()) photo = await commonsPick(['File:' + p18()]);
      if (!photo) {
        const cats = [imo && `Category:IMO ${imo}`, cl.P373?.[0]?.mainsnak?.datavalue?.value && `Category:${cl.P373[0].mainsnak.datavalue.value}`].filter(Boolean);
        for (const cat of cats) {
          const files = await commonsFiles(cat);
          if (files.length && (photo = await commonsPick(files))) break;
        }
      }
      if (!photo && !q && v.name && v.name.length > 3) {
        const r = await wdJson(`${WD}action=wbsearchentities&language=en&type=item&limit=5&search=${encodeURIComponent(v.name)}`);
        const hit = (r?.search || []).find((x) => /\b(ship|vessel|frigate|destroyer|cruiser|corvette|submarine|carrier|patrol|liner|ferry|icebreaker|tanker|class)\b/i.test(x.description || '') && !/disambiguation/i.test(x.description || ''));
        if ((q = hit?.id) && ((cl = await claims(q)), p18())) photo = await commonsPick(['File:' + p18()]);
      }
    } catch (e) {
      err = true;
      log('photo lookup failed:', v.mmsi, e.message);
    }
    photos[v.mmsi] = { v: 2, ...(photo || { url: '' }), t: Date.now(), ...(err ? { err } : {}) };
    writeJson(PHOTOS_FILE, photos);
    return photo;
  })();
  photoLookups.set(v.mmsi, run);
  try {
    return await run;
  } finally {
    photoLookups.delete(v.mmsi);
  }
}

// CruiseMapper's page for a passenger ship (itineraries, schedules, deck plans), for the card's vessel details. Found
// with the site's own ship search (its typeahead's JSON, which answers only with the X-Requested-With header and sends
// no CORS headers, hence asked here and not by the browser), matched on the name without prefixes such as "ms"/"mv".
// Cached in DATA_DIR: found pages 30 days, misses 1 day.
const CRUISEMAPPER_FILE = path.join(DATA_DIR, 'cruisemapper.json');
let cruisemapper = readJson(CRUISEMAPPER_FILE, {}); // NAME -> {url, t}
const shipKey = (n) => String(n || '').toUpperCase().replace(/^(M\/?S|M\/?V|MSS|SS|RMS|MY|SY)\s+/, '').replace(/[^A-Z0-9]+/g, ' ').trim();
async function cruiseMapperUrl(name) {
  const key = shipKey(name);
  if (key.length < 3) return '';
  const c = cruisemapper[key];
  if (c && Date.now() - c.t < (c.url ? 30 : 1) * 86400_000) return c.url;
  let url = '';
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://www.cruisemapper.com/ship/search.json?s=${encodeURIComponent(key.toLowerCase())}`, {
      headers: { ...UA, 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://www.cruisemapper.com/', Accept: 'application/json' },
      signal: ctl.signal,
    });
    const list = r.ok ? await r.json() : [];
    const hit = (Array.isArray(list) ? list : []).find((x) => shipKey(x.name) === key);
    if (hit && /^https:\/\/www\.cruisemapper\.com\/ships\//.test(hit.url || '')) url = hit.url;
  } catch (e) {
    log('CruiseMapper lookup failed:', name, e.message);
    return ''; // not cached: try again next time
  } finally {
    clearTimeout(to);
  }
  cruisemapper[key] = { url, t: Date.now() };
  writeJson(CRUISEMAPPER_FILE, cruisemapper);
  return url;
}

async function sendAlert(v, a, h, d, leaving = false) {
  const name = v.name || `MMSI ${v.mmsi}`, flag = flagOf(v.mmsi);
  const what = a.kind === 'watched' ? name : a.kind === 'warship' ? (a.k.navy ? `${a.k.navy} warship` : 'Warship') : a.kind === 'cruise' ? 'Cruise ship' : 'Coast Guard ship';
  const icon = a.kind === 'watched' ? '⭐' : a.kind === 'warship' ? '⚓' : a.kind === 'cruise' ? '🛳️' : '🛟';
  const bits = [a.k.sub && a.k.sub !== 'Military' && a.kind !== 'cruise' ? a.k.sub : '', v.length ? `${v.length} m` : '', FLAGNAME(flag)].filter(Boolean).join(' · ');
  const move = [v.sog != null ? `${v.sog.toFixed(1)} kn` : '', `${d.toFixed(1)} nm from ${h.name}`, v.dest ? `destination ${v.dest}` : ''].filter(Boolean).join(', ');
  const image = (await shipPhoto(v))?.url || '';
  return send({
    // The same tag for arriving and leaving: the departure replaces the arrival notification if it's still there.
    kind: a.kind, mmsi: v.mmsi, harbour: h.name, priority: 'high', tag: `ais-${a.kind}-${v.mmsi}`, leaving, image,
    title: `${icon} ${what} ${leaving ? 'leaving' : 'entering'} ${h.name}`,
    message: `${a.kind === 'watched' ? [a.k.sub || typeLabel(v.type) || 'Ship', bits].filter(Boolean).join(' · ') : `${name}${bits ? ` · ${bits}` : ''}`}\n${move}`,
  }, settings.channels);
}

// Sends by the chosen routes that are set up (all of them when none are given, as for the test alert).
async function send(alert, channels = Object.keys(ROUTES)) {
  const via = channels.filter((c) => ROUTES[c]);
  const rec = { t: Date.now(), ...alert, via };
  alerts.push(rec);
  alerts = alerts.slice(-200);
  writeJson(ALERTS_FILE, alerts);
  log('alert', alert.kind, alert.title, '|', alert.message.replace(/\n/g, ' | '), via.length ? `(${via.join(' + ')})` : '(not sent)');
  if (!via.length) return rec;
  const by = { webhook: sendWebhook, ntfy: sendNtfy, gmail: sendMail };
  const results = await Promise.all(via.map((c) => by[c](alert)));
  rec.sent = results.some(Boolean);
  writeJson(ALERTS_FILE, alerts);
  return rec;
}

const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// The email: the alert as a small dark card (like WatchTower's), with the ship's photo and a link to the dashboard.
async function sendMail(alert) {
  const head = alert.kind === 'tide' ? ['#0e7490', '🌊 TIDE ALERT'] : alert.kind === 'test' ? ['#15803d', '✅ TEST'] : ['#1d4ed8', '🚢 SHIP ALERT'];
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#0d0e10;color:#e5e7eb;padding:24px">
    <div style="max-width:520px;margin:0 auto;background:#1a1c1e;border:1px solid #333;border-radius:8px;overflow:hidden">
      <div style="background:${head[0]};padding:16px 22px"><h1 style="margin:0;font-size:16px;color:#fff;letter-spacing:1px">${head[1]}</h1></div>
      ${alert.image ? `<img src="${escHtml(alert.image)}" alt="" style="display:block;width:100%;max-height:300px;object-fit:cover">` : ''}
      <div style="padding:22px;font-size:14px;line-height:1.6"><div style="font-size:16px;font-weight:600;margin-bottom:6px">${escHtml(alert.title)}</div><div style="white-space:pre-line">${escHtml(alert.message || '')}</div>
      ${DASHBOARD_URL ? `<p style="margin:16px 0 0"><a href="${escHtml(DASHBOARD_URL)}" style="color:#38bdf8">Open the dashboard</a></p>` : ''}</div>
      <div style="font-size:11px;color:#71717a;text-align:center;padding:14px;border-top:1px solid #27272a">ais-monitor${alert.kind === 'tide' ? ' • tide predictions' : ''}</div>
    </div></div>`;
  try {
    return await MAIL.send({ subject: alert.title, text: `${alert.message || ''}${DASHBOARD_URL ? `\n\n${DASHBOARD_URL}` : ''}`, html });
  } catch (e) {
    log('email failed:', e.message);
    return false;
  }
}

async function postJson(url, obj, headers = {}) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(obj), signal: ctl.signal });
  } finally {
    clearTimeout(to);
  }
}

async function sendWebhook(alert) {
  try {
    const r = await postJson(HA_WEBHOOK, alert);
    if (!r.ok) log('webhook HTTP', r.status);
    return r.ok;
  } catch (e) {
    log('webhook failed:', e.message);
    return false;
  }
}

// ntfy's JSON publishing: POST {topic, title, message, ...} to the server's root.
const NTFY_TAGS = { warship: 'anchor', cruise: 'passenger_ship', coastguard: 'sos', tide: 'ocean', test: 'white_check_mark' };
async function sendNtfy(alert) {
  try {
    const u = new URL(NTFY_URL);
    const msg = {
      topic: u.pathname.replace(/^\/+|\/+$/g, ''), title: alert.title, message: alert.message || '',
      priority: alert.priority === 'high' ? 4 : 3, tags: [NTFY_TAGS[alert.kind] || 'ship'],
      ...(alert.image ? { attach: alert.image } : {}),
      ...(DASHBOARD_URL ? { click: DASHBOARD_URL } : {}),
    };
    const r = await postJson(`${u.origin}/`, msg, NTFY_TOKEN ? { Authorization: `Bearer ${NTFY_TOKEN}` } : {});
    if (!r.ok) log('ntfy HTTP', r.status);
    return r.ok;
  } catch (e) {
    log('ntfy failed:', e.message);
    return false;
  }
}

function updateSettings(p) {
  for (const k of ['warships', 'cruise', 'coastguard', 'departures']) if (typeof p[k] === 'boolean') settings[k] = p[k];
  for (const [k, max] of [['radius', 50], ['cooldownHours', 168]]) {
    const n = Number(p[k]);
    if (p[k] !== undefined && Number.isFinite(n) && n > 0 && n <= max) settings[k] = n;
  }
  if (p.departRadius !== undefined) {
    const n = Number(p.departRadius);
    if (Number.isFinite(n) && n >= 0 && n <= 50) settings.departRadius = n; // 0: same as the harbour circle
  }
  if (Array.isArray(p.watch))
    settings.watch = p.watch.map((w) => ({ mmsi: Number(w?.mmsi), name: String(w?.name || '').slice(0, 40) }))
      .filter((w, i, all) => Number.isInteger(w.mmsi) && w.mmsi > 0 && w.mmsi < 1e9 && all.findIndex((x) => x.mmsi === w.mmsi) === i).slice(0, 100);
  if (Array.isArray(p.harbours)) settings.harbours = p.harbours.filter((n) => LOCATIONS.some((l) => l.name === n));
  const routes = (c) => Object.keys(ROUTES).filter((r) => c.includes(r));
  if (Array.isArray(p.channels)) settings.channels = routes(p.channels);
  const t = p.tides && typeof p.tides === 'object' ? p.tides : null, st = settings.tides;
  if (t) {
    if (Array.isArray(t.channels)) st.channels = routes(t.channels);
    if (typeof t.enabled === 'boolean') st.enabled = t.enabled;
    const n = Number(t.minutesBefore);
    if (t.minutesBefore !== undefined && Number.isFinite(n) && n >= 5 && n <= 360) st.minutesBefore = Math.round(n);
    if (Array.isArray(t.events)) st.events = ['high', 'low'].filter((e) => t.events.includes(e));
    if (Array.isArray(t.stations))
      st.stations = t.stations.filter((x, i, all) => x && TIDE_ID.test(x.id) && all.findIndex((y) => y.id === x.id) === i).slice(0, 20)
        .map((x) => ({ id: x.id, name: String(x.name || '').slice(0, 40) || 'Station' }));
  }
  writeJson(SETTINGS_FILE, settings);
  return settings;
}

// ---- tide alerts -------------------------------------------------------------
// Like WatchTower's: a notification minutesBefore each predicted high and/or low tide at the chosen stations (from the
// Tides tab's list), checked every minute (the tides are cached: CHS 30 min, NOAA 3 h, models 6 h). Each event alerts
// once: the alert history remembers it, so a restart doesn't repeat it. One tag per station, so a station's next alert
// replaces the last on the phone.
const TIDE_ID = /^([0-9a-f]{24}|noaa:\w{5,10}|geo:-?\d+(\.\d+)?,-?\d+(\.\d+)?)$/;
let tideBusy = false;

async function checkTides() {
  const st = settings.tides;
  if (!st.enabled || !st.stations.length || !st.events.length || tideBusy) return;
  tideBusy = true;
  try {
    const now = Date.now();
    for (const s of st.stations) {
      let d;
      try {
        d = await tidesApi.station(s.id);
      } catch (e) {
        log('tide alerts:', s.name, e.message);
        continue;
      }
      for (const ev of tideEvents(d.events)) {
        const mins = (ev.t - now) / 60_000;
        if (mins <= 0 || mins > st.minutesBefore || !st.events.includes(ev.type)) continue;
        // The same event, give or take: model extremes move a minute or two when re-fetched.
        if (alerts.some((x) => x.kind === 'tide' && x.station === s.id && x.tide === ev.type && Math.abs(x.at - ev.t) < 2 * 3600_000)) continue;
        await sendTideAlert(s, d.meta || {}, ev, Math.round(mins));
      }
    }
  } finally {
    tideBusy = false;
  }
}

// Highs and lows aren't labelled (CHS wlp-hilo, model extremes): a high is above its neighbours.
function tideEvents(events) {
  const ev = [...(events || [])].sort((a, b) => a[0] - b[0]);
  return ev.map(([t, v], i) => {
    const a = ev[i - 1], b = ev[i + 1];
    const high = a && b ? v >= a[1] && v >= b[1] : v >= (a || b || [0, -Infinity])[1];
    return { t, v, type: high ? 'high' : 'low' };
  });
}

function sendTideAlert(s, meta, ev, mins) {
  let time;
  try {
    time = new Date(ev.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(meta.tz ? { timeZone: meta.tz } : {}) });
  } catch (e) {
    time = new Date(ev.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const High = ev.type === 'high' ? 'High' : 'Low', inMin = mins >= 90 ? `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min` : `${mins} min`;
  return send({
    kind: 'tide', station: s.id, tide: ev.type, at: ev.t, priority: 'normal', tag: `ais-tide-${s.id.replace(/\W/g, '-')}`,
    title: `🌊 ${High} tide at ${s.name} in ${inMin}`,
    message: `${High} tide ${ev.v.toFixed(2)} m (${(ev.v * 3.28084).toFixed(1)} ft) at ${time}${meta.source ? `\n${meta.source}${meta.datum ? `, above ${meta.datum}` : ''}` : ''}`,
  }, settings.tides.channels);
}

// The settings as the card gets them: plus which alert routes are set up, and the Tides tab's stations to pick from.
async function settingsOut() {
  let tideChoices = [];
  try {
    tideChoices = await tidesApi.list();
  } catch (e) {}
  return { ...settings, webhook: ROUTES.webhook, ntfy: ROUTES.ntfy, gmail: ROUTES.gmail, tideChoices };
}

// ---- HTTP ------------------------------------------------------------------

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, authorization' };
function body(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 50_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(s ? JSON.parse(s) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.xml': 'application/xml', '.glb': 'model/gltf-binary' };
// Files are versioned by the card's modification time (index.html's __V__), so browsers pick up a new card at once.
function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) return sendJson(res, { error: 'not found' }, 404);
    const ext = path.extname(file);
    if (ext === '.html') buf = Buffer.from(buf.toString().replaceAll('__V__', String(Math.round(fs.statSync(path.join(__dirname, 'dist', 'ships-card.js')).mtimeMs))));
    // Ship models (dist/ship-*.glb, up to ~2 MB) are cached for a week: a changed model gets a new file name.
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.glb' ? 'public, max-age=604800' : 'no-cache', ...CORS });
    res.end(buf);
  });
}

// CesiumJS for the 3D views (dist/cesium/, 13 MB, shipped with the card). Revalidated by ETag, so a new Cesium version
// is picked up at once (its Workers too), and text files are gzipped once and kept in memory.
const CESIUM_DIR = path.join(__dirname, 'dist', 'cesium');
const cesiumGz = new Map();
function sendCesium(req, res, rel) {
  const file = path.join(CESIUM_DIR, rel);
  if (!file.startsWith(CESIUM_DIR + path.sep)) return sendJson(res, { error: 'not found' }, 404);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return sendJson(res, { error: 'not found' }, 404);
    const etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
    const ext = path.extname(file);
    const gzip = /^\.(js|css|json|svg|xml)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding', ...CORS };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, h);
      return res.end();
    }
    fs.readFile(file, (err, buf) => {
      if (err) return sendJson(res, { error: 'not found' }, 404);
      if (gzip) {
        const c = cesiumGz.get(file);
        if (c?.etag === etag) buf = c.buf;
        else cesiumGz.set(file, { etag, buf: (buf = zlib.gzipSync(buf)) });
        h['Content-Encoding'] = 'gzip';
      }
      res.writeHead(200, h);
      res.end(buf);
    });
  });
}

function sendJson(res, obj, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS });
  res.end(JSON.stringify(obj));
}
function publicVessel(v, c) {
  const k = classify(v);
  const out = {
    mmsi: v.mmsi, name: v.name || '', callsign: v.callsign || '', imo: v.imo || null, type: v.type ?? null, typeLabel: typeLabel(v.type),
    cls: k.cls, sub: k.sub, navy: k.navy || null, flag: flagOf(v.mmsi), length: v.length || null, beam: v.beam || null, ant: v.ant || null, draught: v.draught || null,
    dest: v.dest || '', eta: v.eta || null, lat: v.lat, lon: v.lon, sog: v.sog ?? null, cog: v.cog ?? null, hdg: v.hdg ?? null,
    status: v.status ?? null, classB: !!v.classB, posAge: v.posAt ? Math.round((Date.now() - v.posAt) / 1000) : null,
    staticAge: v.staticAt ? Math.round((Date.now() - v.staticAt) / 1000) : null,
  };
  if (c && v.lat !== undefined) {
    out.dist = Math.round(dist(c.lat, c.lon, v.lat, v.lon) * 100) / 100;
    out.brg = Math.round(bearing(c.lat, c.lon, v.lat, v.lon));
  }
  return out;
}

// Vessels inside a map view (bbox=south,west,north,east). Zoomed far out there can be thousands, so it thins them
// evenly: a 48 x 30 grid over the view, the largest vessels in each cell first, up to `limit` in all.
function inView(url, c, live) {
  const [s, w, n, e] = (url.searchParams.get('bbox') || '').split(',').map(Number);
  if (![s, w, n, e].every(Number.isFinite)) return { error: 'bbox=south,west,north,east' };
  const limit = Math.min(3000, Number(url.searchParams.get('limit')) || 1500);
  const sel = Number(url.searchParams.get('sel')) || 0;
  const lonIn = w <= e ? (lon) => lon >= w && lon <= e : (lon) => lon >= w || lon <= e; // across the antimeridian
  const lonSpan = w <= e ? e - w : 360 - w + e;
  const inside = live.filter((v) => v.lat >= s && v.lat <= n && lonIn(v.lon));
  let pick = inside;
  if (inside.length > limit) {
    const cols = 48, rows = 30, cells = new Map();
    inside.sort((a, b) => (b.length || 0) - (a.length || 0));
    const cap = Math.max(1, Math.ceil(limit / (cols * rows)) + 1);
    pick = [];
    for (const v of inside) {
      if (pick.length >= limit) break;
      const cx = Math.floor((((v.lon - w + 360) % 360) / lonSpan) * cols), cy = Math.floor(((v.lat - s) / (n - s)) * rows);
      const k = cy * cols + cx, cnt = cells.get(k) || 0;
      if (cnt >= cap) continue;
      cells.set(k, cnt + 1);
      pick.push(v);
    }
    // Room left: the next-largest vessels anywhere in view.
    if (pick.length < limit) {
      const got = new Set(pick);
      for (const v of inside) {
        if (pick.length >= limit) break;
        if (!got.has(v)) pick.push(v);
      }
    }
  }
  if (sel && !pick.some((v) => v.mmsi === sel) && vessels.get(sel)?.lat !== undefined) pick.push(vessels.get(sel));
  return { total: inside.length, shown: pick.length, vessels: pick.map((v) => publicVessel(v, c)) };
}

// Tides (Canadian Hydrographic Service), for the Tides tab: the nearest station to each location by default.
const tidesApi = require('./tides')({ dataDir: DATA_DIR, isAdmin: (req) => AUTH.isAdmin(req), locations: () => LOCATIONS, worldtidesKey: env('WORLDTIDES_KEY') });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }
  if (p.startsWith('/api/port')) {
    try {
      if (await port.handle(req, res, url, sendJson)) return;
    } catch (e) {
      log('port:', e.stack || e.message);
      return sendJson(res, { error: e.message }, 500);
    }
  }
  if (p.startsWith('/api/tides')) {
    try {
      if (await tidesApi(req, res, url, sendJson, body)) return;
    } catch (e) {
      return sendJson(res, { error: e.message }, 502);
    }
  }
  const center = () => {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    return url.searchParams.has('lat') && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : LOCATIONS[0] || AREAS[0];
  };
  if (p === '/api/status' || p === '/api/config') {
    const live = [...vessels.values()].filter((v) => v.posAt && Date.now() - v.posAt < KEEP_POSITION_MS).length;
    return sendJson(res, {
      ok: stats.connected && Date.now() - stats.lastMsg < 120_000, ...stats, key: !!KEY, provider: PROVIDER, worldwide: worldwide(),
      ...(worldDenied && { worldwideDenied: true }), areas: AREAS,
      locations: LOCATIONS, closest: CLOSEST, vessels: live, known: vessels.size,
    });
  }
  const liveVessels = () => [...vessels.values()].filter((v) => v.lat !== undefined && Date.now() - v.posAt < KEEP_POSITION_MS);
  if (p === '/api/vessels' && url.searchParams.has('bbox')) return sendJson(res, inView(url, center(), liveVessels()));
  if (p === '/api/vessels') {
    const c = center(), n = Math.min(500, Number(url.searchParams.get('n')) || CLOSEST);
    const live = liveVessels();
    // Distance for everyone (cheap), details only for the closest n.
    const list = live.map((v) => [dist(c.lat, c.lon, v.lat, v.lon), v]).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, v]) => publicVessel(v, c));
    const counts = {};
    for (const v of list) counts[v.cls] = (counts[v.cls] || 0) + 1;
    return sendJson(res, { center: c, total: live.length, counts, vessels: list });
  }
  if (p === '/api/places') return sendJson(res, await placeSearch(url.searchParams.get('q') || '', req.headers['accept-language']));
  if (p === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim().toUpperCase();
    if (q.length < 2) return sendJson(res, []);
    const c = center(), digits = /^\d+$/.test(q);
    const hits = [];
    for (const v of vessels.values()) {
      if (v.lat === undefined) continue;
      const name = (v.name || '').toUpperCase();
      const score = digits
        ? (String(v.mmsi).startsWith(q) || String(v.imo || '').startsWith(q) ? 1 : 0)
        : name === q ? 3 : name.startsWith(q) ? 2 : name.includes(q) || (v.callsign || '').toUpperCase() === q ? 1 : 0;
      if (score) hits.push([score, v.posAt || 0, v]);
    }
    hits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    return sendJson(res, hits.slice(0, 20).map(([, , v]) => publicVessel(v, c)));
  }
  if (p === '/api/cruisemapper') return cruiseMapperUrl(url.searchParams.get('name')).then((u) => sendJson(res, { url: u || null }));
  const ph = /^\/api\/photo\/(\d{9})$/.exec(p);
  if (ph) {
    const v = vessels.get(Number(ph[1]));
    if (!v) return sendJson(res, { error: 'unknown vessel' }, 404);
    return sendJson(res, (await shipPhoto(v)) || { url: null });
  }
  const m = /^\/api\/vessel\/(\d{9})$/.exec(p);
  if (m) {
    const v = vessels.get(Number(m[1]));
    if (!v) return sendJson(res, { error: 'unknown vessel' }, 404);
    return sendJson(res, { ...publicVessel(v, center()), track: v.track.map(([t, lat, lon, sog]) => ({ t, lat, lon, sog })) });
  }
  if (p === '/api/auth') return sendJson(res, AUTH.status(req));
  if (p === '/api/login' && req.method === 'POST') {
    try {
      const r = await AUTH.login(req, (await body(req)).password);
      return sendJson(res, r.body, r.status);
    } catch (e) {
      return sendJson(res, { error: e.message }, 400);
    }
  }
  // The owner's side: alert settings, the alert history, test alerts and editing the saved locations.
  const write = req.method !== 'GET' && req.method !== 'HEAD';
  if ((/^\/api\/(settings|alerts|test-alert)$/.test(p) || (p === '/api/locations' && write)) && !AUTH.isAdmin(req)) return sendJson(res, { error: 'sign in to change alerts' }, 401);
  if (p === '/api/locations' && req.method === 'GET') return sendJson(res, LOCATIONS);
  if (p === '/api/locations' && req.method === 'POST') {
    try {
      const b = await body(req);
      return sendJson(res, editLocations(b.op || 'add', b));
    } catch (e) {
      return sendJson(res, { error: e.message }, 400);
    }
  }
  if (p === '/api/settings' && req.method === 'GET') return sendJson(res, await settingsOut());
  if (p === '/api/settings' && (req.method === 'PUT' || req.method === 'POST')) {
    try {
      updateSettings(await body(req));
    } catch (e) {
      return sendJson(res, { error: e.message }, 400);
    }
    checkTides().catch((e) => log('tide alerts:', e.message));
    return sendJson(res, await settingsOut());
  }
  if (p === '/api/alerts') return sendJson(res, alerts.slice(-100).reverse());
  if (p === '/api/test-alert' && req.method === 'POST') {
    const t = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return sendJson(res, await send({ kind: 'test', priority: 'normal', tag: 'ais-test', title: '🚢 Ship alerts are working', message: `Test from ais-monitor at ${t}.` }));
  }
  // The standalone dashboard: the card without Home Assistant (web/), the card itself (dist/), optional settings.
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendFile(res, path.join(__dirname, 'web', 'index.html'));
  if (req.method === 'GET' && p.startsWith('/dist/cesium/')) return sendCesium(req, res, p.slice('/dist/cesium/'.length));
  if (req.method === 'GET' && /^\/(web|dist)\/[\w.-]+$/.test(p)) return sendFile(res, path.join(__dirname, p));
  if (req.method === 'GET' && p === '/card-config.json') return sendJson(res, { ...(CESIUM_TOKEN ? { cesium_token: CESIUM_TOKEN } : {}), ...(SDR ? { sdr: SDR } : {}), ...readJson(path.join(DATA_DIR, 'card.json'), {}) });
  if (p === '/api') return sendJson(res, { service: 'ais-monitor', endpoints: ['/api/status', '/api/vessels?lat=&lon=&n=', '/api/vessel/<mmsi>', '/api/photo/<mmsi>', '/api/cruisemapper?name=', '/api/tides?station=', '/api/tides/stations?q=&lat=&lon=', '/api/tides/defaults', '/api/tides/saved', '/api/port', '/api/port/stats?period=&at=&op=&grp=&berth=&q=', '/api/port/schedule?days=', '/api/settings', '/api/alerts', '/api/test-alert', '/api/auth', '/api/login'] });
  sendJson(res, { error: 'not found' }, 404);
});

server.listen(PORT, () => log(`ais-monitor on :${PORT} (dashboard at /, alerts: ${[HA_WEBHOOK && 'HA webhook', NTFY_URL && 'ntfy', MAIL.ready && `email to ${MAIL.to.join(', ')}`].filter(Boolean).join(' + ') || 'none set'}, ${AUTH.required ? 'guests read-only' : 'no sign-in'}), ${AREAS.length} areas, ${LOCATIONS.length} locations, ${vessels.size} vessels remembered`));
connect();
setInterval(save, WORLDWIDE ? 300_000 : 120_000);
setInterval(() => checkTides().catch((e) => log('tide alerts:', e.message)), 60_000);
// Message rate over the last minute, for the status.
let lastCount = 0;
setInterval(() => {
  stats.rate = Math.round(((stats.messages - lastCount) / 60) * 10) / 10;
  lastCount = stats.messages;
}, 60_000);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    save();
    process.exit(0);
  });
}
