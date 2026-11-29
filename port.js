'use strict';
// Port calls at the home port, for the card's Port tab: every ship that comes in and stops (alongside a berth or at
// anchor) is logged when it leaves, one JSON line per call in DATA_DIR/port-<name>.jsonl, so each port keeps its own
// history. There is no free archive of past AIS positions (unlike OpenSky for planes), so the log starts the day this
// runs. /api/port/stats and /api/port/schedule work out the numbers, the regular services and the cruise season from it.
//
// How a call is seen: a ship (class A, 50 m or more; no tugs, pilots, fishing or pleasure craft) inside the port area
// that stops: sog under 0.5 kn for 10 minutes, or at once when it says it's moored / at anchor. Each stop is placed at
// the nearest berth (a circle around each terminal), else an anchorage, else "at anchor" / an unnamed spot. Moving
// between stops (shifting berths, anchorage to berth) stays the same call; it ends when the ship leaves the area. Times
// come from the ship's own position reports: arrival = first stop, alongside = first berth, departure = the end of the
// last stop. Through a gap in AIS coverage they're the last report before it (marked estimated).
//
// A call:
//   {id, mmsi, name, imo, cs, type, tl, cls, sub, flag, len, op, grp, entered, arr, along, dep, left, berth,
//    stops: [{k: b|a|s, n, f, t, est?}], wait, alongMs, from, to, destIn, destOut, how}
// with `from` / `to` ({code, name, cc} or {text}) from the AIS destination: the one before this port (the ship's
// previous destination, or the "A>B" form), and the one it sets when it leaves. `how`: seen (watched in and out), start
// (already in port when logging began), gap (a gap in coverage around its arrival or departure), lost (not heard again
// for 3 days), pass (in the area for 3 hours or more without a stop seen).

const fs = require('fs');
const path = require('path');

const MIN = 60_000, HOUR = 3600_000, DAY = 86400_000;

// Halifax: berths from OpenStreetMap / CanVec (terminal quays), radii to cover a ship alongside. Anchorages roughly.
const HALIFAX = {
  name: 'Halifax Harbour', lat: 44.6, lon: -63.56, radius: 9, codes: ['CAHAL', 'CAHFX'], names: ['HALIFAX'], cruisemapper: 97,
  berths: [
    ['South End Container Terminal (PSA)', 44.6275, -63.5630, 400],
    ['Ocean Terminals (Piers 24–34)', 44.6335, -63.5652, 260],
    ['Seaport cruise piers (20–23)', 44.6385, -63.5652, 280],
    ['Halifax Shipyard (Irving)', 44.6570, -63.5800, 280],
    ['HMC Dockyard', 44.6640, -63.5885, 450],
    ['Richmond Terminals (Pier 9)', 44.6720, -63.6010, 400],
    ['Fairview Cove Container Terminal', 44.6675, -63.6266, 450],
    ['Bedford Institute (BIO)', 44.6817, -63.6128, 300],
    ['National Gypsum', 44.6928, -63.6179, 320],
    ['Tufts Cove generating station', 44.6776, -63.6040, 200],
    ['Irving Oil Woodside', 44.6470, -63.5474, 300],
    ['Ocean research centre (COVE)', 44.6608, -63.5565, 220],
    ['Imperial Oil Dartmouth', 44.6370, -63.5387, 350],
    ['Shearwater jetty', 44.6280, -63.5220, 300],
    ['McAsphalt Eastern Passage', 44.6227, -63.5124, 180],
    ['Autoport', 44.6202, -63.5111, 250],
    ['Valero Eastern Passage', 44.6163, -63.5056, 200],
  ],
  anchorages: [['Bedford Basin anchorage', 44.700, -63.650, 3000], ['Outer harbour anchorage', 44.555, -63.515, 5000]],
};

// Operators from the ship's name: liner, ro-ro and cruise companies whose ships carry their name (most don't: bulk
// carriers and tankers stay "other"). [regex, name, kind] — kind: liner, roro, cruise, ferry, navy, gov.
const OPERATORS = [
  [/^MSC\b/, 'MSC', 'liner'], [/^(MAERSK|SEALAND)\b/, 'Maersk', 'liner'], [/^CMA CGM\b|^APL\b/, 'CMA CGM', 'liner'],
  [/^(HAPAG|.* EXPRESS$)/, 'Hapag-Lloyd', 'liner'], [/^ZIM\b/, 'ZIM', 'liner'], [/^ONE\b/, 'Ocean Network Express', 'liner'],
  [/^(COSCO|CSCL)\b/, 'COSCO', 'liner'], [/^OOCL\b/, 'OOCL', 'liner'], [/^EVER\b/, 'Evergreen', 'liner'], [/^(HMM|HYUNDAI)\b/, 'HMM', 'liner'],
  [/^YM\b/, 'Yang Ming', 'liner'], [/^ATLANTIC (STAR|SAIL|SKY|SEA|SUN|CONVEYOR|COMPANION|CONCERT|CARTIER|CARRIER)\b/, 'Atlantic Container Line', 'liner'],
  [/^NIRINT\b/, 'Nirint', 'liner'], [/^OCEANEX\b/, 'Oceanex', 'liner'], [/^MELFI\b/, 'Melfi Lines', 'liner'], [/^(EIMSKIP|.*FOSS$)/, 'Eimskip', 'liner'],
  [/^(HOEGH|HÖEGH)\b/, 'Höegh Autoliners', 'roro'], [/^GLOVIS\b/, 'Hyundai Glovis', 'roro'], [/ HIGHWAY$/, 'K Line', 'roro'],
  [/ ACE$/, 'MOL', 'roro'], [/ LEADER$/, 'NYK', 'roro'], [/^GRANDE\b/, 'Grimaldi', 'roro'], [/^ARC\b/, 'American Roll-on Roll-off', 'roro'],
  [/^SIEM\b/, 'Siem Car Carriers', 'roro'],
  [/^CARNIVAL\b/, 'Carnival', 'cruise'], [/^NORWEGIAN\b|^PRIDE OF AMERICA$/, 'Norwegian Cruise Line', 'cruise'], [/ OF THE SEAS$/, 'Royal Caribbean', 'cruise'],
  [/^CELEBRITY\b/, 'Celebrity Cruises', 'cruise'], [/PRINCESS$/, 'Princess Cruises', 'cruise'], [/DAM$/, 'Holland America', 'cruise'],
  [/^QUEEN (MARY|ELIZABETH|VICTORIA|ANNE)\b/, 'Cunard', 'cruise'], [/^VIKING\b/, 'Viking', 'cruise'], [/^SEVEN SEAS\b/, 'Regent Seven Seas', 'cruise'],
  [/^SILVER\b/, 'Silversea', 'cruise'], [/^(LE|L')\s?[A-Z]/, 'Ponant', 'cruise'], [/^AIDA/, 'AIDA', 'cruise'], [/^MEIN SCHIFF\b/, 'TUI Cruises', 'cruise'],
  [/^SEABOURN\b/, 'Seabourn', 'cruise'], [/^DISNEY\b/, 'Disney Cruise Line', 'cruise'], [/^AZAMARA\b/, 'Azamara', 'cruise'],
  [/^(INSIGNIA|NAUTICA|REGATTA|SIRENA|MARINA|RIVIERA|VISTA|ALLURA)$/, 'Oceania Cruises', 'cruise'], [/^(EUROPA|EUROPA 2|HANSEATIC .*)$/, 'Hapag-Lloyd Cruises', 'cruise'],
  [/^(SCARLET|VALIANT|RESILIENT|BRILLIANT) LADY$/, 'Virgin Voyages', 'cruise'], [/^(STAR (PRIDE|BREEZE|LEGEND)|WIND (SPIRIT|SURF|STAR))$/, 'Windstar', 'cruise'],
  [/^(AMERA|BOLETTE|BALMORAL|BOREALIS)$/, 'Fred. Olsen', 'cruise'], [/^(OCEAN|NATIONAL GEOGRAPHIC|SH) /, 'Expedition', 'cruise'],
  [/^(CCGS|CGS)\b/, 'Canadian Coast Guard', 'gov'],
];

module.exports = function portLog(o) {
  const { dataDir, env, num, log, readJson, writeJson, dist, classify, typeLabel, flagOf, vessels, locations, ua } = o;

  // ---- the port ----------------------------------------------------------------------------------------------------
  // HOME_PORT_NAME / _LAT / _LON / _RADIUS_NM, else the first of LOCATIONS. Berths and anchorages: HOME_PORT_BERTHS /
  // HOME_PORT_ANCHORAGES as "Name:lat,lon,metres;...", else the built-in Halifax ones when the port is Halifax.
  const parseCircles = (s) => String(s || '').split(';').map((x) => /^\s*([^:]+?)\s*:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(\d+)\s*$/.exec(x)).filter(Boolean)
    .map((m) => [m[1].slice(0, 60), Number(m[2]), Number(m[3]), Math.min(20000, Number(m[4]))]);
  const loc0 = locations()[0] || {};
  const P = {
    name: env('HOME_PORT_NAME', loc0.name || ''), lat: num('HOME_PORT_LAT', loc0.lat), lon: num('HOME_PORT_LON', loc0.lon), radius: num('HOME_PORT_RADIUS_NM', 0),
    codes: env('HOME_PORT_CODES').toUpperCase().split(/[\s,;]+/).filter(Boolean), names: [], berths: parseCircles(env('HOME_PORT_BERTHS')),
    anchorages: parseCircles(env('HOME_PORT_ANCHORAGES')), cruisemapper: env('HOME_PORT_CRUISEMAPPER'), minLength: num('HOME_PORT_MIN_LENGTH', 50),
  };
  const isHalifax = Number.isFinite(P.lat) && dist(P.lat, P.lon, 44.64, -63.57) < 6;
  if (isHalifax) {
    if (!env('HOME_PORT_LAT')) Object.assign(P, { lat: HALIFAX.lat, lon: HALIFAX.lon });
    if (!P.radius) P.radius = HALIFAX.radius;
    if (!P.codes.length) P.codes = HALIFAX.codes;
    P.names = HALIFAX.names;
    if (!env('HOME_PORT_BERTHS')) P.berths = HALIFAX.berths;
    if (!env('HOME_PORT_ANCHORAGES')) P.anchorages = HALIFAX.anchorages;
    if (!P.cruisemapper) P.cruisemapper = String(HALIFAX.cruisemapper);
  }
  if (!P.radius) P.radius = 6;
  const enabled = !!P.name && Number.isFinite(P.lat) && Number.isFinite(P.lon) && !/^(off|none|false)$/i.test(env('HOME_PORT'));
  // The port's own name word(s) for destinations typed out ("HALIFAX", "HALIFAX NS"): the name's first word.
  if (!P.names.length && P.name) P.names = [P.name.toUpperCase().split(/[\s,]+/)[0]];
  const slug = P.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'port';
  const CALLS_FILE = path.join(dataDir, `port-${slug}.jsonl`);
  const STATE_FILE = path.join(dataDir, `port-${slug}-state.json`);
  const latBox = P.radius / 60 + 0.02, lonBox = P.radius / (60 * Math.cos((P.lat || 0) * (Math.PI / 180))) + 0.02;
  if (enabled) log(`port log: ${P.name} (${P.lat}, ${P.lon}, ${P.radius} nm, ${P.berths.length} berths, ${P.anchorages.length} anchorages, codes ${P.codes.join(' ') || 'none'})`);
  else log('port log off: set HOME_PORT_NAME (or LOCATIONS) for the Port tab');

  // ---- UN/LOCODE ports, for destinations ---------------------------------------------------------------------------
  // The UN's code list (datasets/un-locode on GitHub, 7 MB CSV), only the places that are ports, kept in
  // DATA_DIR/locode-ports.json and refreshed every 90 days. code -> [name, country, lat, lon].
  const LOCODE_URL = 'https://raw.githubusercontent.com/datasets/un-locode/main/data/code-list.csv';
  const LOCODE_FILE = path.join(dataDir, 'locode-ports.json');
  let locode = {}, locodeByName = new Map();
  function indexLocode(map) {
    locode = map;
    locodeByName = new Map();
    for (const [code, [name]] of Object.entries(map)) {
      const k = nameKey(name);
      if (!locodeByName.has(k)) locodeByName.set(k, []);
      locodeByName.get(k).push(code);
    }
  }
  const nameKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  function csvRow(line) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') out.push(cur), (cur = '');
      else cur += c;
    }
    out.push(cur);
    return out;
  }
  const coord = (s) => {
    const m = /^(\d{2})(\d{2})([NS])\s+(\d{3})(\d{2})([EW])$/.exec(String(s).trim());
    if (!m) return [null, null];
    return [(Number(m[1]) + Number(m[2]) / 60) * (m[3] === 'S' ? -1 : 1), (Number(m[4]) + Number(m[5]) / 60) * (m[6] === 'W' ? -1 : 1)];
  };
  async function loadLocode() {
    const c = readJson(LOCODE_FILE, null);
    if (c?.map) indexLocode(c.map);
    if (c?.t && Date.now() - c.t < 90 * DAY) return;
    try {
      const r = await fetch(LOCODE_URL, { headers: ua, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const lines = (await r.text()).split('\n'), head = csvRow(lines[0]);
      const ix = (n) => head.indexOf(n);
      const [iC, iL, iN, iF, iX] = [ix('Country'), ix('Location'), ix('NameWoDiacritics'), ix('Function'), ix('Coordinates')];
      const map = {};
      for (const l of lines.slice(1)) {
        if (!l) continue;
        const f = csvRow(l);
        if (!f[iF] || f[iF][0] !== '1' || !f[iC] || !f[iL]) continue;
        const [la, lo] = coord(f[iX]);
        map[f[iC] + f[iL]] = [f[iN], f[iC], la && Math.round(la * 100) / 100, lo && Math.round(lo * 100) / 100];
      }
      writeJson(LOCODE_FILE, { t: Date.now(), map });
      indexLocode(map);
      log(`UN/LOCODE: ${Object.keys(map).length} ports`);
    } catch (e) {
      log('UN/LOCODE download failed:', e.message);
    }
  }

  // An AIS destination as a port: "CAHAL", "CA HAL", "CAHAL>USNYC", "USNYC=>CAHAL", "HALIFAX NS", "NEW YORK"...
  // -> {from, to}, each {code, name, cc} or {text} (or null: blank, "FOR ORDERS", "SEA TRIALS"...).
  const NOT_PORT = /^(FOR ORDERS?|ORDERS|SEA ?TRIALS?|TRIALS|MILITARY ?OPS?|NAVY|FISHING|TOWING|SURVEY|RESEARCH|SAR|PATROL|EXERCISE|TBA|TBN|NIL|NONE|NA|N\/A|UNKNOWN|\?+)$/;
  function onePort(s, near) {
    s = s.replace(/[_.*]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || s.length < 2 || NOT_PORT.test(s)) return null;
    const m = /^([A-Z]{2})\s?-?\s?([A-Z2-9]{3})(\s.*)?$/.exec(s);
    if (m && locode[m[1] + m[2]]) {
      const [name, cc] = locode[m[1] + m[2]];
      return { code: m[1] + m[2], name, cc };
    }
    if (m && P.codes.includes(m[1] + m[2])) return { code: P.codes[0], name: P.name, cc: '' };
    // A name, maybe with a province / country after it ("HALIFAX NS", "ANTWERP,BELGIUM"): the longest leading words
    // that name a port; the nearest one to the ship when several do.
    const words = s.split(/[\s,/()-]+/).filter(Boolean);
    for (let n = Math.min(words.length, 4); n >= 1; n--) {
      const codes = locodeByName.get(nameKey(words.slice(0, n).join(' ')));
      if (!codes?.length) continue;
      const best = near && codes.length > 1 ? codes.map((c) => [c, locode[c]]).filter(([, x]) => x[2] != null).sort((a, b) => dist(near.lat, near.lon, a[1][2], a[1][3]) - dist(near.lat, near.lon, b[1][2], b[1][3]))[0]?.[0] || codes[0] : codes[0];
      const [name, cc] = locode[best];
      return { code: best, name, cc };
    }
    return { text: s.slice(0, 30) };
  }
  function parseDest(raw, near) {
    const s = String(raw || '').toUpperCase().trim();
    if (!s) return { from: null, to: null };
    const parts = s.split(/\s*(?:=>|->|>|\bTO\b|\/\/)\s*/).filter((x) => x.trim());
    if (parts.length >= 2) return { from: onePort(parts[0], near), to: onePort(parts[parts.length - 1], near) };
    return { from: null, to: onePort(s, near) };
  }
  const isHere = (p) => !!p && ((p.code && (P.codes.includes(p.code) || nearHere(p.code))) || (!!p.text && P.names.some((n) => p.text.startsWith(n))));
  const nearHere = (code) => {
    const x = locode[code];
    return !!x && x[2] != null && dist(P.lat, P.lon, x[2], x[3]) <= P.radius + 3;
  };

  // ---- which ships, and their operator -----------------------------------------------------------------------------
  function operatorOf(v, k) {
    if (k.cls === 'mil') return { op: k.sub && k.sub !== 'Military' ? k.sub : 'Navy', kind: 'navy' };
    const name = String(v.name || '').toUpperCase();
    for (const [re, op, kind] of OPERATORS) if (re.test(name)) return { op, kind };
    return { op: '', kind: '' };
  }
  // Groups for the type filter: cargo, tanker, cruise, passenger (ferries), navy, gov, other.
  function groupOf(v, k, kind) {
    if (k.cls === 'mil') return 'navy';
    if (k.cls === 'gov') return 'gov';
    if (kind === 'cruise' || (k.cls === 'com' && k.sub === 'Cruise ship')) return 'cruise';
    if (v.type >= 60 && v.type <= 69) return 'passenger';
    if (v.type >= 80 && v.type <= 89) return 'tanker';
    if ((v.type >= 70 && v.type <= 79) || kind === 'liner' || kind === 'roro') return 'cargo';
    return 'other';
  }
  const SKIP_TYPES = new Set([30, 31, 32, 36, 37, 50, 52, 53]);
  function eligible(v) {
    if (v.classB || SKIP_TYPES.has(v.type)) return false;
    if (/\b(PILOT|TUG)\b/.test(String(v.name || '').toUpperCase())) return false;
    if (v.length) return v.length >= P.minLength;
    return v.type >= 60 && v.type <= 89; // size not sent yet: the big types only
  }

  // ---- places -----------------------------------------------------------------------------------------------------
  const M_PER_NM = 1852;
  function placeOf(lat, lon, status) {
    let best = null;
    for (const [n, la, lo, r] of P.berths) {
      const d = dist(lat, lon, la, lo) * M_PER_NM;
      if (d <= r && (!best || d < best.d)) best = { k: 'b', n, d };
    }
    if (best) return best;
    for (const [n, la, lo, r] of P.anchorages) {
      const d = dist(lat, lon, la, lo) * M_PER_NM;
      if (d <= r && (!best || d < best.d)) best = { k: 'a', n, d };
    }
    if (best) return best;
    if (status === 1) return { k: 'a', n: 'At anchor' };
    return { k: 's', n: `Stopped near ${lat.toFixed(3)}, ${lon.toFixed(3)}`, lat, lon };
  }
  const samePlace = (a, b, lat, lon) => a.n === b.n || (a.k === 's' && b.k === 's' && dist(lat, lon, a.lat, a.lon) * M_PER_NM < 400) || (a.k === 'a' && b.k === 'a' && a.n === 'At anchor');

  // ---- the log ------------------------------------------------------------------------------------------------------
  let calls = []; // finished calls, oldest first
  const byId = new Map();
  function loadCalls() {
    calls = [];
    byId.clear();
    try {
      for (const l of fs.readFileSync(CALLS_FILE, 'utf8').split('\n')) {
        if (!l) continue;
        try {
          const c = JSON.parse(l);
          if (c.upd) Object.assign(byId.get(c.upd) || {}, c.set || {}); // a later fix to an earlier call (its next port)
          else calls.push(c), byId.set(c.id, c);
        } catch (e) {}
      }
    } catch (e) {}
    calls.sort((a, b) => a.arr - b.arr);
    if (enabled) log(`port log: ${calls.length} calls`);
  }
  function addCall(c) {
    let i = calls.length;
    while (i > 0 && calls[i - 1].arr > c.arr) i--;
    calls.splice(i, 0, c);
    byId.set(c.id, c);
    fs.appendFileSync(CALLS_FILE, JSON.stringify(c) + '\n');
  }
  function updateCall(id, set) {
    const c = byId.get(id);
    if (!c) return;
    Object.assign(c, set);
    fs.appendFileSync(CALLS_FILE, JSON.stringify({ upd: id, set }) + '\n');
  }

  // Per ship in or near the port: {call, cand, lastAt, lastIn, firstIn, out}. call = the call in progress:
  // {mmsi, entered, start, stops: [...], stop (the current one, open), destIn, from}.
  const state = new Map(), bootAt = Date.now();
  for (const [k, s] of Object.entries(readJson(STATE_FILE, {}))) state.set(Number(k), s);

  function shipInfo(v) {
    const k = classify(v), o = operatorOf(v, k);
    return { name: v.name || '', imo: v.imo || null, cs: v.callsign || '', type: v.type ?? null, tl: typeLabel(v.type), cls: k.cls, sub: k.sub, flag: flagOf(v.mmsi), len: v.length || null, op: o.op, grp: groupOf(v, k, o.kind), kind: o.kind };
  }
  const fromOf = (v) => {
    const near = v.lat !== undefined ? { lat: v.lat, lon: v.lon } : null;
    const cur = parseDest(v.dest, near);
    if (cur.from && !isHere(cur.from)) return cur.from;
    const prev = parseDest(v.prevDest, near);
    const p = prev.to && !isHere(prev.to) ? prev.to : prev.from && !isHere(prev.from) ? prev.from : null;
    return p;
  };
  const toOf = (v) => {
    const d = parseDest(v.dest, v.lat !== undefined ? { lat: v.lat, lon: v.lon } : null);
    return d.to && !isHere(d.to) ? d.to : null;
  };

  function closeStop(st, t, est) {
    const s = st.call?.stop;
    if (!s) return;
    s.t = t;
    if (est) s.est = true;
    if (s.t - s.f >= 5 * MIN || s.k !== 's') st.call.stops.push(s); // a short unnamed stop (waiting for a pilot, a tug) isn't one
    st.call.stop = null;
  }

  function finishCall(v, st, leftAt, how) {
    const c = st.call;
    st.call = null;
    if (!c) return;
    if (c.stop) closeStop(st, c.stop.last, how !== 'seen');
    const stops = c.stops;
    if (!stops.length) {
      // In the area a long time without a stop seen (coverage gaps): log it as a pass-through visit.
      if (!(c.entered && leftAt - c.entered >= 3 * HOUR)) return;
      stops.push({ k: 's', n: 'Not seen stopped', f: c.entered, t: leftAt, est: true });
      how = 'pass';
    }
    const berths = stops.filter((s) => s.k === 'b'), firstB = berths[0];
    const dur = new Map();
    for (const s of stops) dur.set(s.n, (dur.get(s.n) || 0) + (s.t - s.f));
    const main = (berths.length ? berths : stops).map((s) => s.n).sort((a, b) => dur.get(b) - dur.get(a))[0];
    const arr = stops[0].f, dep = stops[stops.length - 1].t;
    const rec = {
      id: `${v.mmsi}-${arr}`, mmsi: v.mmsi, ...shipInfo(v), entered: c.entered || null, arr, along: firstB ? firstB.f : null, dep, left: leftAt || null,
      berth: main, stops: stops.map(({ k, n, f, t, est }) => ({ k, n, f, t, ...(est ? { est } : {}) })),
      wait: firstB ? stops.filter((s) => s.k === 'a' && s.f < firstB.f).reduce((a, s) => a + (s.t - s.f), 0) : 0,
      alongMs: berths.reduce((a, s) => a + (s.t - s.f), 0), from: c.from || fromOf(v), to: toOf(v), destIn: c.destIn || '', destOut: v.dest || '',
      how: how === 'seen' && c.start ? 'start' : how === 'seen' && c.gap ? 'gap' : how,
    };
    delete rec.kind;
    addCall(rec);
    st.lastCall = { id: rec.id, dep, to: !!rec.to };
  }

  // Each position report (the caller checks it's a ship). Cheap for ships nowhere near.
  function onPosition(v, now = Date.now()) {
    if (!enabled) return;
    let st = state.get(v.mmsi);
    if (!st && (Math.abs(v.lat - P.lat) > latBox || Math.abs(v.lon - P.lon) > lonBox)) return;
    const d = dist(P.lat, P.lon, v.lat, v.lon), inside = d <= P.radius;
    if (!st) {
      if (!eligible(v)) return;
      // First seen inside the area: in port when logging began (the first half hour), else came in through a gap.
      state.set(v.mmsi, (st = { lastAt: 0, fresh: inside ? (now - bootAt < 30 * MIN ? 'boot' : 'gap') : false }));
    }
    const gap = st.lastAt && now - st.lastAt > 2 * HOUR;
    const prevAt = st.lastAt;
    st.lastAt = now;
    if (!inside) {
      if (st.call && d > P.radius + 0.5) finishCall(v, st, gap ? prevAt : now, gap ? 'gap' : 'seen');
      if (!st.call) {
        st.out = now;
        st.cand = null;
        st.fresh = false;
        st.entered = null;
        if (d > P.radius + 15 && now - (st.lastCall?.dep || 0) > DAY) state.delete(v.mmsi);
      }
      return;
    }
    // Inside the port area.
    if (!st.entered && !st.call) st.entered = st.fresh ? null : gap ? null : now; // crossing in (unknown when first seen inside)
    st.lastIn = now;
    if (!eligible(v)) return;
    const sog = v.sog, status = v.status;
    const stopped = sog != null ? sog < 0.5 || ((status === 1 || status === 5) && sog < 1.0) : status === 1 || status === 5;
    const c = st.call;
    if (!stopped) {
      st.cand = null;
      if (c?.stop) closeStop(st, now - c.stop.last <= 20 * MIN ? now : c.stop.last + 3 * MIN, now - c.stop.last > 20 * MIN);
      return;
    }
    const pl = placeOf(v.lat, v.lon, status);
    if (c?.stop && samePlace(c.stop, pl, v.lat, v.lon)) {
      c.stop.last = now;
      st.cand = null;
      return;
    }
    // A new stop: right away when it says it's moored / at anchor, else once it's stayed put 10 minutes.
    if (!st.cand || !samePlace(st.cand, pl, v.lat, v.lon)) st.cand = { ...pl, f: now };
    if (!(status === 1 || status === 5) && now - st.cand.f < 10 * MIN) return;
    const from = st.cand.f;
    st.cand = null;
    if (c?.stop) closeStop(st, from, gap);
    if (!st.call) {
      st.call = { entered: st.entered || null, stops: [], destIn: v.dest || '', from: fromOf(v), start: st.fresh === 'boot', gap: st.fresh === 'gap' || !!gap };
      st.fresh = false;
    }
    st.call.stop = { k: pl.k, n: pl.n, f: from, last: now, ...(pl.k === 's' ? { lat: v.lat, lon: v.lon } : {}) };
  }

  // A ship changed its destination: after a call here, that's where it went next.
  function onDest(v) {
    const st = state.get(v.mmsi), lc = st?.lastCall;
    if (!lc || lc.to || Date.now() - lc.dep > 2 * DAY) return;
    const to = toOf(v);
    if (!to) return;
    updateCall(lc.id, { to, destOut: v.dest });
    lc.to = true;
  }

  // Housekeeping: a call whose ship hasn't been heard for 3 days ends where it was last seen.
  function tidy() {
    const now = Date.now();
    for (const [mmsi, st] of state) {
      if (st.call && now - st.lastAt > 3 * DAY) finishCall(vessels.get(mmsi) || { mmsi }, st, st.lastIn || st.lastAt, 'lost');
      if (!st.call && now - st.lastAt > 2 * DAY) state.delete(mmsi);
    }
  }
  function save() {
    if (!enabled) return;
    tidy();
    writeJson(STATE_FILE, Object.fromEntries(state));
  }

  // ---- stats ---------------------------------------------------------------------------------------------------------
  // Periods in this machine's local time (set TZ in .env to the port's time zone), as for the Local Airport tab.
  function periodOf(period, at) {
    const d = new Date(at), Y = d.getFullYear(), Mo = d.getMonth(), D = d.getDate();
    if (period === 'hour') {
      const from = new Date(Y, Mo, D, d.getHours()).getTime();
      return { from, to: from + HOUR, slots: Array.from({ length: 12 }, (_, i) => from + i * 5 * MIN), prev: from - HOUR, next: from + HOUR };
    }
    if (period === 'month') {
      const n = new Date(Y, Mo + 1, 0).getDate();
      return { from: new Date(Y, Mo, 1).getTime(), to: new Date(Y, Mo + 1, 1).getTime(), slots: Array.from({ length: n }, (_, i) => new Date(Y, Mo, i + 1).getTime()), prev: new Date(Y, Mo - 1, 1).getTime(), next: new Date(Y, Mo + 1, 1).getTime() };
    }
    if (period === 'year') return { from: new Date(Y, 0, 1).getTime(), to: new Date(Y + 1, 0, 1).getTime(), slots: Array.from({ length: 12 }, (_, i) => new Date(Y, i, 1).getTime()), prev: new Date(Y - 1, 0, 1).getTime(), next: new Date(Y + 1, 0, 1).getTime() };
    return { from: new Date(Y, Mo, D).getTime(), to: new Date(Y, Mo, D + 1).getTime(), slots: Array.from({ length: 24 }, (_, i) => new Date(Y, Mo, D, i).getTime()), prev: new Date(Y, Mo, D - 1).getTime(), next: new Date(Y, Mo, D + 1).getTime() };
  }

  // The calls in progress, as calls (dep null) for the stats.
  function activeCalls() {
    const out = [];
    for (const [mmsi, st] of state) {
      const c = st.call;
      if (!c) continue;
      const v = vessels.get(mmsi) || { mmsi };
      const stops = [...c.stops, ...(c.stop ? [{ ...c.stop, t: null }] : [])];
      if (!stops.length) continue;
      const berths = stops.filter((s) => s.k === 'b');
      const cur = c.stop || stops[stops.length - 1];
      out.push({
        id: `${mmsi}-${stops[0].f}`, mmsi, ...shipInfo(v), entered: c.entered, arr: stops[0].f, along: berths[0]?.f || null, dep: null, left: null,
        berth: (berths[berths.length - 1] || cur).n, stops: stops.map(({ k, n, f, t }) => ({ k, n, f, t })), wait: 0, alongMs: 0, from: c.from || fromOf(v),
        to: toOf(v), destIn: c.destIn, destOut: v.dest || '', how: c.start ? 'start' : c.gap ? 'gap' : 'seen', now: { k: cur.k, n: cur.n, since: cur.f, moving: !c.stop, heard: st.lastAt },
      });
    }
    return out.sort((a, b) => a.arr - b.arr);
  }

  const portKey = (p) => (p ? p.code || p.text || '' : '');
  // Filters: op (operator, "-" none), grp (type group), berth, q (text: ship, IMO, MMSI, operator, port, berth).
  function callFilter({ op, grp, berth, q }) {
    const qs = String(q || '').trim().toUpperCase();
    return (c) => {
      if (op && (op === '-' ? c.op : c.op !== op)) return false;
      if (grp && c.grp !== grp) return false;
      if (berth && !c.stops.some((s) => s.n === berth)) return false;
      if (!qs) return true;
      return [c.name, c.op, String(c.mmsi), String(c.imo || ''), c.cs, c.tl, c.sub, c.berth, c.from?.code, c.from?.name, c.from?.text, c.to?.code, c.to?.name, c.to?.text, c.flag]
        .some((x) => x && String(x).toUpperCase().includes(qs));
    };
  }

  function stats(period, at, filter = {}) {
    if (!['hour', 'day', 'month', 'year'].includes(period)) period = 'day';
    const now = Date.now(), Pd = periodOf(period, Number.isFinite(at) ? Math.min(at, now) : now);
    const slots = Pd.slots.map((t) => ({ t, arr: 0, dep: 0 }));
    const keep = callFilter(filter), act = activeCalls();
    const all = [...calls, ...act].filter(keep);
    const ops = new Map(), ships = new Map(), berths = new Map(), ports = new Map(), grps = new Map(), list = [];
    const tot = { arr: 0, dep: 0, ships: 0, alongMs: 0, along: 0, wait: 0, waited: 0, est: 0 };
    const slotOf = (t) => {
      let s = slots.length - 1;
      while (s > 0 && slots[s].t > t) s--;
      return slots[s];
    };
    const add = (map, k, init, dir) => {
      const x = map.get(k) || { ...init, arr: 0, dep: 0 };
      x[dir]++;
      map.set(k, x);
      return x;
    };
    for (const c of all) {
      const end = c.dep ?? now;
      if (!(c.arr < Pd.to && end >= Pd.from)) continue;
      list.push(c);
      const inArr = c.arr >= Pd.from && c.arr < Pd.to && c.how !== 'start', inDep = c.dep != null && c.dep >= Pd.from && c.dep < Pd.to;
      for (const [dir, yes, t] of [['arr', inArr, c.arr], ['dep', inDep, c.dep]]) {
        if (!yes) continue;
        slotOf(t)[dir]++;
        tot[dir]++;
        add(ops, c.op || '', { op: c.op || '', name: c.op || 'Other / not known' }, dir);
        const sh = add(ships, c.mmsi, { mmsi: c.mmsi, name: c.name, op: c.op, grp: c.grp, flag: c.flag, len: c.len, tl: c.tl, sub: c.sub, berths: new Set() }, dir);
        sh.berths.add(c.berth);
        add(grps, c.grp, { grp: c.grp }, dir);
        const pk = portKey(dir === 'arr' ? c.from : c.to), pp = dir === 'arr' ? c.from : c.to;
        if (pk) add(ports, pk, { code: pp.code || '', name: pp.name || pp.text, cc: pp.cc || '' }, dir);
      }
      if (inArr && c.wait) (tot.wait += c.wait), tot.waited++;
      if (inDep && c.alongMs) (tot.alongMs += c.alongMs), tot.along++;
      if (c.how === 'gap' || c.how === 'pass' || c.how === 'lost') tot.est++;
      for (const s of c.stops) {
        if (!(s.f < Pd.to && (s.t ?? now) >= Pd.from)) continue;
        const b = berths.get(s.n) || { name: s.n, k: s.k, calls: 0, ms: 0, ships: new Set() };
        b.calls++;
        b.ms += (s.t ?? now) - s.f;
        b.ships.add(c.mmsi);
        berths.set(s.n, b);
      }
    }
    tot.ships = ships.size;
    const by = (x) => -(x.arr + x.dep);
    const busiest = slots.reduce((b, s) => (s.arr + s.dep > (b ? b.arr + b.dep : 0) ? s : b), null);
    const first = calls[0]?.arr ?? act[0]?.arr ?? null;
    return {
      port: portInfo(), period, from: Pd.from, to: Pd.to, prev: first && first < Pd.from ? Pd.prev : null, next: Pd.next > now ? null : Pd.next,
      since: startedAt(), count: calls.length, totals: tot, slots, busiest: busiest && busiest.arr + busiest.dep ? busiest : null,
      operators: [...ops.values()].sort((a, b) => by(a) - by(b)),
      ships: [...ships.values()].sort((a, b) => by(a) - by(b)).slice(0, 200).map((s) => ({ ...s, berths: [...s.berths] })),
      berths: [...berths.values()].sort((a, b) => b.calls - a.calls || b.ms - a.ms).map((b) => ({ ...b, ships: b.ships.size, avg: Math.round(b.ms / b.calls) })),
      ports: [...ports.values()].sort((a, b) => by(a) - by(b)).slice(0, 40), groups: [...grps.values()].sort((a, b) => by(a) - by(b)),
      list: list.sort((a, b) => b.arr - a.arr).slice(0, 500), inport: Number.isFinite(at) && at < now - HOUR ? [] : act.filter(keep),
    };
  }

  // When the log began: the first time this ran (kept in the state file's sidecar), else the first call.
  const STARTED_FILE = path.join(dataDir, `port-${slug}-started.json`);
  let started = readJson(STARTED_FILE, null)?.t;
  if (enabled && !started) writeJson(STARTED_FILE, { t: (started = Date.now()) });
  const startedAt = () => Math.min(started || Infinity, calls[0]?.arr || Infinity);
  function portInfo() {
    return { name: P.name, lat: P.lat, lon: P.lon, radius: P.radius, codes: P.codes, berths: P.berths.map(([n, lat, lon, r]) => ({ n, lat, lon, r })), anchorages: P.anchorages.map(([n, lat, lon, r]) => ({ n, lat, lon, r })), cruisemapper: !!cmId };
  }

  // ---- schedule --------------------------------------------------------------------------------------------------------
  const dayStart = (t) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const minsOf = (t) => {
    const d = new Date(t);
    return d.getHours() * 60 + d.getMinutes();
  };
  // Mean time of day as an angle (23:50 and 00:10 average to midnight) and the mean distance from it.
  function circMean(mins) {
    const a = mins.map((x) => (x / 1440) * 2 * Math.PI);
    const mean = ((Math.atan2(a.reduce((s, x) => s + Math.sin(x), 0), a.reduce((s, x) => s + Math.cos(x), 0)) / (2 * Math.PI)) * 1440 + 1440) % 1440;
    const spread = mins.reduce((s, x) => s + Math.min(Math.abs(x - mean), 1440 - Math.abs(x - mean)), 0) / mins.length;
    return { time: Math.round(mean), spread: Math.round(spread) };
  }
  const top = (list, f) => {
    const c = new Map();
    for (const x of list) {
      const v = f(x);
      if (v) c.set(v, (c.get(v) || 0) + 1);
    }
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  };
  const topPort = (list, f) => {
    const k = top(list, (c) => portKey(f(c)));
    return k ? f(list.find((c) => portKey(f(c)) === k)) : null;
  };
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
  };
  const nextOn = (wd, mean, now) => {
    const today = dayStart(now);
    for (let k = 0; k < 8; k++) {
      const d = new Date(today + k * DAY + 3 * HOUR);
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(mean / 60), mean % 60).getTime();
      if (d.getDay() === wd && t > now - HOUR) return t;
    }
    return null;
  };

  function schedule(days = 182, filter = {}) {
    const now = Date.now(), since = now - days * DAY, keep = callFilter(filter);
    const list = [...calls, ...activeCalls()].filter((c) => c.arr >= since && c.how !== 'start' && keep(c));
    const firstDay = Math.max(dayStart(since), dayStart(startedAt() === Infinity ? now : startedAt()));
    const weeksOn = (wd) => {
      let n = 0;
      for (let t = firstDay; t <= now; t = dayStart(t + 36 * HOUR)) if (new Date(t).getDay() === wd) n++;
      return n;
    };
    // Liner services: calls by the same line (or, line unknown, between the same two ports) on the same weekday, whatever
    // the ship: a weekly loop sends a different ship each week.
    const svc = new Map();
    for (const c of list) {
      if (c.grp !== 'cargo' && !(c.op && ['liner', 'roro'].includes(operatorKind(c.op)))) continue;
      const route = `${portKey(c.from) || '?'}>${portKey(c.to) || '?'}`;
      if (!c.op && route === '?>?') continue;
      const k = `${c.op || 'route:' + route}|${new Date(c.arr).getDay()}`;
      if (!svc.has(k)) svc.set(k, []);
      svc.get(k).push(c);
    }
    const services = [];
    for (const [k, cs] of svc) {
      const weeks = new Set(cs.map((c) => Math.floor((dayStart(c.arr) - 4 * DAY) / (7 * DAY)))); // Monday-ish weeks
      if (weeks.size < 2) continue;
      const wd = new Date(cs[0].arr).getDay(), { time, spread } = circMean(cs.map((c) => minsOf(c.arr))), expected = weeksOn(wd);
      const stays = cs.filter((c) => c.dep).map((c) => c.dep - c.arr);
      const rate = expected ? Math.min(1, weeks.size / expected) : 0;
      const regular = weeks.size >= 3 && rate >= 0.4 && spread <= 240;
      services.push({
        key: k, op: cs[0].op || '', wd, time, spread, calls: cs.length, weeks: weeks.size, expected, rate, regular,
        stay: stays.length ? Math.round(median(stays)) : null, berth: top(cs, (c) => c.berth), from: topPort(cs, (c) => c.from), to: topPort(cs, (c) => c.to),
        ships: [...new Map(cs.map((c) => [c.mmsi, { mmsi: c.mmsi, name: c.name }])).values()], last: cs[cs.length - 1].arr, first: cs[0].arr,
        next: regular ? nextOn(wd, time, now) : null,
      });
    }
    // Ships that keep coming back (ferries, ro-ro, coastal tankers, feeders): by ship, how often and on which days.
    const bySh = new Map();
    for (const c of list) {
      if (!bySh.has(c.mmsi)) bySh.set(c.mmsi, []);
      bySh.get(c.mmsi).push(c);
    }
    const ships = [];
    for (const cs of bySh.values()) {
      if (cs.length < 2) continue;
      const gaps = cs.slice(1).map((c, i) => c.arr - cs[i].arr), gap = median(gaps);
      const dev = gaps.length ? gaps.reduce((s, g) => s + Math.abs(g - gap), 0) / gaps.length : 0;
      const flew = Array(7).fill(0);
      for (const c of cs) flew[new Date(c.arr).getDay()]++;
      const { time, spread } = circMean(cs.map((c) => minsOf(c.arr)));
      const regular = cs.length >= 3 && gap >= 12 * HOUR && dev <= gap * 0.35;
      const last = cs[cs.length - 1], stays = cs.filter((c) => c.dep).map((c) => c.dep - c.arr);
      ships.push({
        mmsi: last.mmsi, name: last.name, op: last.op, grp: last.grp, flag: last.flag, len: last.len, tl: last.tl, calls: cs.length, every: Math.round(gap), dev: Math.round(dev),
        days: flew, time, spread, regular, berth: top(cs, (c) => c.berth), from: topPort(cs, (c) => c.from), to: topPort(cs, (c) => c.to),
        stay: stays.length ? Math.round(median(stays)) : null, first: cs[0].arr, last: last.arr, inport: !last.dep, next: regular && last.dep ? last.arr + gap : null,
      });
    }
    return {
      port: portInfo(), days, since: startedAt(), count: calls.length, services: services.sort((a, b) => b.weeks - a.weeks || a.wd - b.wd || a.time - b.time),
      ships: ships.sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)), expected: expected(filter), cruise: cruiseSeason(new Date(now).getFullYear(), filter),
    };
  }
  const operatorKind = (op) => OPERATORS.find(([, o]) => o === op)?.[2] || '';

  // A quick test before parsing a destination: does it mention this port's code or name at all?
  const hereRe = new RegExp([...P.codes.map((c) => c.slice(0, 2) + '\\W?' + c.slice(2)), ...P.names].join('|') || '^$', 'i');
  // Heading here: ships whose AIS destination is this port (and not in port now), with their ETA.
  function expected(filter = {}) {
    const now = Date.now(), keep = callFilter(filter), out = [];
    for (const v of vessels.values()) {
      if (!v.dest || !hereRe.test(v.dest) || !v.posAt || now - v.posAt > 3 * DAY || v.classB) continue;
      const st = state.get(v.mmsi);
      if (st?.call) continue;
      const d = parseDest(v.dest);
      if (!isHere(d.to)) continue;
      if (!eligible(v)) continue;
      const from = d.from && !isHere(d.from) ? d.from : parseDest(v.prevDest).to;
      const nm = v.lat !== undefined ? dist(P.lat, P.lon, v.lat, v.lon) : null;
      if (nm != null && nm <= P.radius) continue; // here already (not heard stopped since the log started)
      // The ETA (month/day/hour/minute, UTC, no year): the nearest such date to now.
      let eta = null;
      if (v.eta) {
        const y = new Date().getUTCFullYear();
        eta = [y - 1, y, y + 1].map((yy) => Date.UTC(yy, v.eta.m - 1, v.eta.d, v.eta.h, v.eta.min)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
      }
      // Recently left (it hasn't updated its destination yet), or a stale ETA long past while far away: not coming.
      if (st?.lastCall && now - st.lastCall.dep < DAY) continue;
      const byDist = nm != null && v.sog > 3 ? now + (nm / v.sog) * HOUR : null;
      if (eta && eta < now - 2 * DAY && !(nm != null && nm < 300)) continue;
      if (eta && eta > now + 30 * DAY) continue;
      if (!eta && !(nm != null && nm < 600)) continue;
      const c = { mmsi: v.mmsi, ...shipInfo(v), from: from && !isHere(from) ? from : null, to: null, berth: '', stops: [], eta, byDist, nm: nm != null ? Math.round(nm) : null, sog: v.sog ?? null, dest: v.dest, heard: v.posAt };
      if (!keep(c)) continue;
      out.push(c);
    }
    const when = (c) => (c.eta && c.eta > now - DAY ? c.eta : c.byDist || c.eta || Infinity);
    return out.sort((a, b) => when(a) - when(b)).slice(0, 150);
  }

  // ---- cruise season: CruiseMapper's published schedule beside what AIS saw ---------------------------------------
  // CruiseMapper (cruisemapper.com, which the card already links ships to) lists each port's cruise calls by month,
  // with arrival and departure times (port local time). Fetched for the current and coming months once a day, kept in
  // DATA_DIR/cruise-schedule.json; a month keeps the last copy fetched while it was current (the site trims past
  // months). HOME_PORT_CRUISEMAPPER = the site's port number (Halifax 97; blank elsewhere: looked up by name, "off").
  let cmId = /^\d+$/.test(P.cruisemapper) ? Number(P.cruisemapper) : null;
  const CM_FILE = path.join(dataDir, 'cruise-schedule.json');
  let cm = readJson(CM_FILE, { months: {} });
  const CM_HEAD = { ...ua, Referer: 'https://www.cruisemapper.com/', Accept: 'text/html,application/json' };
  const monthKey = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const decode = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  async function cmMonth(month) {
    const r = await fetch(`https://www.cruisemapper.com/ports/x-port-${cmId}?month=${month}`, { headers: CM_HEAD, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text(), tb = /portItemSchedule[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(html);
    const months = [...html.matchAll(/<option value="(\d{4}-\d\d)"/g)].map((m) => m[1]);
    const rows = [];
    for (const tr of (tb?.[1] || '').split(/<tr[^>]*>/).slice(1)) {
      const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
      if (td.length < 4) continue;
      const date = /(\d{1,2}) ([A-Za-z]+), (\d{4})/.exec(decode(td[0]));
      const ship = decode(td[1]), line = /title="([^"]*?)(?: Cruises)? cruise line"/.exec(td[1])?.[1] || '', url = /href="(https:\/\/www\.cruisemapper\.com\/ships\/[^"]+)"/.exec(td[1])?.[1] || '';
      if (!date || !ship) continue;
      const day = new Date(`${date[2]} ${date[1]}, ${date[3]}`);
      const at = (hm) => {
        const m = /(\d{1,2}):(\d\d)/.exec(decode(hm));
        return m ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(m[1]), Number(m[2])).getTime() : null;
      };
      rows.push({ day: day.getTime(), ship, line, url, arr: at(td[2]), dep: at(td[3]) });
    }
    return { rows, months };
  }
  let cmBusy = false;
  async function refreshCruise() {
    if (!enabled || cmBusy || /^(off|none|false)$/i.test(P.cruisemapper)) return;
    cmBusy = true;
    try {
      if (!cmId) {
        const q = P.name.split(/\s+/)[0];
        const r = await fetch(`https://www.cruisemapper.com/port/search.json?s=${encodeURIComponent(q.toLowerCase())}`, { headers: { ...CM_HEAD, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
        const hits = r.ok ? await r.json() : [];
        const hit = (Array.isArray(hits) ? hits : []).find((h) => nameKey(h.title) === nameKey(q));
        if (!hit) return void (P.cruisemapper = 'off');
        cmId = hit.id;
        log(`CruiseMapper port ${cmId} for ${P.name}`);
      }
      const now = Date.now(), cur = monthKey(now);
      // This month, then the months the site lists from now on (only the ones with calls; the list comes with this
      // month's page): the next three refreshed daily, the rest weekly.
      const todo = [cur];
      for (let j = 0; j < todo.length; j++) {
        const m = todo[j], have = cm.months[m];
        if (!have || now - have.t >= (j < 4 ? DAY : 7 * DAY) - 10 * MIN) {
          try {
            const r = await cmMonth(m);
            cm.months[m] = { t: now, rows: r.rows };
            if (m === cur) cm.listed = [...new Set(r.months)];
          } catch (e) {
            log('CruiseMapper schedule', m, 'failed:', e.message);
            break;
          }
          await new Promise((ok) => setTimeout(ok, 3000)); // gently
        }
        if (j === 0) for (const x of cm.listed || []) if (x > cur) todo.push(x);
      }
      cm.port = cmId;
      writeJson(CM_FILE, cm);
    } catch (e) {
      log('CruiseMapper schedule failed:', e.message);
    } finally {
      cmBusy = false;
    }
  }

  const shipKey = (n) => String(n || '').toUpperCase().replace(/^(M\/?S|M\/?V|MSS|SS|RMS|MY|SY)\s+/, '').replace(/[^A-Z0-9]+/g, '');
  // The year's cruise calls: each scheduled one with the AIS call that matches it (same ship, same day), and the AIS
  // cruise calls the schedule doesn't have.
  function cruiseSeason(year, filter = {}) {
    const from = new Date(year, 0, 1).getTime(), to = new Date(year + 1, new Date().getMonth() + 1, 1).getTime(), keep = callFilter(filter);
    const inWin = (m) => m >= monthKey(from) && m < monthKey(to);
    const seen = [...calls, ...activeCalls()].filter((c) => c.grp === 'cruise' && c.arr >= from && c.arr < to && keep(c));
    const sched = Object.entries(cm.months || {}).filter(([m]) => inWin(m)).flatMap(([, x]) => x.rows || [])
      .filter((r) => !filter.q || r.ship.toUpperCase().includes(String(filter.q).toUpperCase()) || r.line.toUpperCase().includes(String(filter.q).toUpperCase()));
    const used = new Set(), out = [];
    for (const r of sched.sort((a, b) => a.day - b.day || (a.arr || 0) - (b.arr || 0))) {
      const k = shipKey(r.ship);
      const c = seen.find((x) => !used.has(x.id) && shipKey(x.name) === k && Math.abs(dayStart(x.arr) - r.day) <= DAY && (x.arr < r.day + 2 * DAY));
      if (c) used.add(c.id);
      out.push({ day: r.day, ship: r.ship, line: r.line, url: r.url, arr: r.arr, dep: r.dep, ais: c ? { mmsi: c.mmsi, arr: c.arr, dep: c.dep, berth: c.berth } : null });
    }
    for (const c of seen) if (!used.has(c.id)) out.push({ day: dayStart(c.arr), ship: c.name, line: c.op, arr: null, dep: null, ais: { mmsi: c.mmsi, arr: c.arr, dep: c.dep, berth: c.berth }, unscheduled: true });
    const months = Object.keys(cm.months || {}).filter(inWin).sort();
    return { year, logFrom: startedAt(), source: cmId ? `https://www.cruisemapper.com/ports/x-port-${cmId}` : null, months, calls: out.sort((a, b) => a.day - b.day || (a.arr || a.ais?.arr || 0) - (b.arr || b.ais?.arr || 0)) };
  }

  // ---- HTTP ------------------------------------------------------------------------------------------------------------
  async function handle(req, res, url, sendJson) {
    const p = url.pathname;
    if (!p.startsWith('/api/port')) return false;
    if (!enabled) return sendJson(res, { port: null, error: 'no home port set (HOME_PORT_NAME, or LOCATIONS)' }), true;
    const q = url.searchParams, f = { op: q.get('op') || '', grp: q.get('grp') || '', berth: q.get('berth') || '', q: q.get('q') || '' };
    if (p === '/api/port/stats') return sendJson(res, stats(q.get('period') || 'day', Number(q.get('at') || NaN), f)), true;
    if (p === '/api/port/schedule') return sendJson(res, schedule(Math.max(28, Math.min(730, Number(q.get('days')) || 182)), f)), true;
    if (p === '/api/port') return sendJson(res, portInfo()), true;
    return false;
  }

  if (enabled) {
    loadCalls();
    loadLocode();
    setInterval(loadLocode, DAY);
    setTimeout(refreshCruise, 20_000);
    setInterval(refreshCruise, 6 * HOUR);
  }
  return { onPosition, onDest, save, handle, enabled, info: portInfo, _test: { parseDest, placeOf, isHere, operatorOf: (v) => operatorOf(v, classify(v)), state, calls: () => calls, finishCall } };
};
