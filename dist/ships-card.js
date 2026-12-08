// Ships card for Home Assistant (custom:ships-card). See README.md.
// The vessels closest to a chosen location from ais-monitor (AIS via Open Waters, aisstream.io before 2027), on a map, in a sortable list and
// one at a time, classified as military, government, commercial, service, fishing or private.
// Tides tab: Canadian Hydrographic Service tides at the locations (tides-card.js, loaded by the card; the monitor relays
// CHS, whose certificate browsers no longer trust).
// Bridge tab: the selected vessel's view from its bridge over Google's photorealistic 3D world (ships-bridge.js,
// CesiumJS from cesium/ next to this file, loaded only when the tab opens; needs a Cesium ion token, pasted into the tab).
// Install: copy ships-card.js, ships-bridge.js, tides-card.js and the cesium/ folder to /config/www/, add /local/ships-card.js as a JavaScript module
// resource (ships-bridge.js is loaded by the card, not a resource of its own).

const DEFAULTS = {
  title: "Ships",
  monitor: [], // ais-monitor, e.g. ["http://192.168.1.20:7110", "http://100.x.y.z:7110"] (LAN, then VPN)
  n: 50, // how many closest vessels
  rings: [1, 2, 5, 10, 25], // nm around the chosen location
  refresh: 10, // seconds
  map_height: null,
  markers: [], // your own landmarks on the map: a list of {name, lat, lon, sub, note}; false hides the shipwrecks too
  cesium_token: "", // optional: Cesium ion token for the Bridge tab (or paste it into the tab; saved to your HA profile)
  sdr: null, // Listen panel (map + Bridge): a Pi-SDR receiver, {url, channels: [{name, freq (MHz), scan?, area?}...]} (NFM); see sdr-listen.js
  monitor_token: "", // ais-monitor with ADMIN_PASSWORD: its admin token (or sign in on the Alerts tab; saved to your HA profile)
  ship_models: true, // Bridge tab's Follow view: realistic 3D ships (ship-*.glb next to this file, CREDITS.md); false = simple built-in ones
};

// Major shipwrecks and naval losses, drawn on the map (filter: Wrecks). Positions from public sources; `approx` where
// the wreck's exact position isn't published or is only known roughly. Tap one for its note.
const WRECKS = [
  // kind, name, lat, lon, date, lost, note, approx
  { kind: "civil", name: "RMS Titanic", lat: 41.7256, lon: -49.9469, date: "15 April 1912", lost: "about 1,500",
    note: "Struck an iceberg at 11:40 p.m. on 14 April and sank at 2:20 a.m.; about 1,500 of the 2,224 aboard were lost. " +
      "The wreck lies 3,800 m (12,500 ft) down in two main pieces and was found in 1985. " +
      "Ships sent from Halifax recovered most of the victims found; 150 are buried in Halifax, 121 of them in Fairview Lawn Cemetery." },
  { kind: "civil", name: "SS Atlantic", lat: 44.462, lon: -63.717, date: "1 April 1873", lost: "about 535", approx: true,
    note: "The White Star liner, short of coal on her way to Halifax, struck Mars Rock off Meagher's Island near Terence Bay at night. " +
      "Local fishermen and residents rescued survivors from the rocks; many of the dead are buried at Terence Bay." },
  { kind: "civil", name: "SS Mont-Blanc (Halifax Explosion)", lat: 44.669, lon: -63.596, date: "6 December 1917", lost: "about 2,000", approx: true,
    note: "The munitions ship collided with SS Imo in the Narrows, caught fire and exploded at 9:04:35 a.m.: the largest man-made explosion " +
      "before the atomic bomb. About 2,000 people were killed, many of them children on their way to school and families watching the fire " +
      "from their windows, and some 9,000 were injured, hundreds of them in the eyes by flying glass. Richmond, in Halifax's North End, " +
      "was levelled, the Mi'kmaq settlement at Turtle Grove in Dartmouth was destroyed, and 6,000 people were left homeless as a blizzard set in. " +
      "Train dispatcher Vince Coleman stayed at his telegraph to stop an incoming train and was killed at his post. " +
      "The victims are remembered at the Fort Needham Memorial Bell Tower; the unidentified dead are buried at Fairview Lawn Cemetery. " +
      "Boston's rescue train is still thanked every year with Nova Scotia's gift of a Christmas tree." },
  { kind: "civil", name: "RMS Empress of Ireland", lat: 48.625, lon: -68.408, date: "29 May 1914", lost: "1,012",
    note: "Rammed by the collier Storstad in fog in the St. Lawrence off Pointe-au-Père, she sank in 14 minutes: " +
      "Canada's worst peacetime maritime disaster." },
  { kind: "civil", name: "SS Caribou", lat: 47.3, lon: -59.4, date: "14 October 1942", lost: "137", approx: true,
    note: "The Newfoundland ferry, crossing from North Sydney to Port aux Basques, was torpedoed by U-69 in the Cabot Strait. " +
      "Many of the dead were women and children." },
  { kind: "civil", name: "Ocean Ranger", lat: 46.73, lon: -48.83, date: "15 February 1982", lost: "84", approx: true,
    note: "The semi-submersible drilling rig capsized in a winter storm on the Grand Banks, 170 nm off St. John's. All 84 crew were lost." },
  // Sable Island, "Graveyard of the Atlantic": individual wreck sites on its shifting bars are only roughly known.
  { kind: "civil", name: "Sable Island: Graveyard of the Atlantic", lat: 43.935, lon: -59.91, date: "1583 to the 20th century", approx: true,
    note: "Fog, strong currents and shifting sandbars running out for miles from each end of this crescent of sand have claimed more than " +
      "350 recorded ships. Nova Scotia set up a lifesaving station here in 1801, the Humane Establishment, " +
      "whose crews and horses rescued hundreds of shipwrecked people. Few wrecks remain visible: the sand buries them." },
  { kind: "civil", name: "Delight (Gilbert expedition)", lat: 44.0, lon: -60.25, date: "29 August 1583", lost: "most of her crew", approx: true,
    note: "Sir Humphrey Gilbert's supply ship ran onto the bars off Sable Island on the way home from claiming Newfoundland for England: " +
      "the island's first recorded wreck. Gilbert himself was lost when his own ship foundered on the voyage home." },
  { kind: "civil", name: "Francis", lat: 43.95, lon: -60.08, date: "December 1799", lost: "all aboard", approx: true,
    note: "The ship carrying Prince Edward, Duke of Kent's household and belongings to Halifax was wrecked on Sable with no survivors. " +
      "The loss led to the island's lifesaving station two years later." },
  { kind: "civil", name: "SS State of Virginia", lat: 43.92, lon: -59.96, date: "July 1879", lost: "9", approx: true,
    note: "The passenger steamer ran ashore on Sable's south side in fog; most aboard were saved by the island's lifesavers, " +
      "but several women and children drowned when a lifeboat capsized in the surf." },
  { kind: "naval", name: "HMS Barbadoes", lat: 43.96, lon: -59.85, date: "September 1812", approx: true,
    note: "The Royal Navy frigate was wrecked on Sable Island's bars during the War of 1812, one of several warships the island claimed." },
  { kind: "civil", name: "La Bourgogne", lat: 43.0, lon: -60.1, date: "4 July 1898", lost: "about 549", approx: true,
    note: "The French liner, New York to Le Havre, collided in fog with the sailing ship Cromartyshire about 60 miles south of Sable Island " +
      "and sank in under an hour. Of some 300 women aboard, only one survived; the conduct of some of the crew caused an outcry." },
  { kind: "civil", name: "RMS Lusitania", lat: 51.41, lon: -8.55, date: "7 May 1915", lost: "1,198",
    note: "Torpedoed by U-20 off the Old Head of Kinsale, Ireland, she sank in 18 minutes. " +
      "128 Americans were among the dead, turning US opinion against Germany." },
  { kind: "civil", name: "HMHS Britannic", lat: 37.7014, lon: 24.2842, date: "21 November 1916", lost: "30",
    note: "Titanic's younger sister, serving as a hospital ship, struck a mine in the Kea Channel. " +
      "The largest passenger ship on the sea floor." },
  { kind: "civil", name: "SS Andrea Doria", lat: 40.4917, lon: -69.85, date: "26 July 1956", lost: "46",
    note: "The Italian liner was struck by MS Stockholm in fog off Nantucket and sank 11 hours later; " +
      "the rescue of over 1,600 people was one of the largest in history." },
  { kind: "civil", name: "SS Central America", lat: 31.58, lon: -77.03, date: "12 September 1857", lost: "425", approx: true,
    note: "The 'Ship of Gold' sank in a hurricane off the Carolinas carrying tons of California gold; " +
      "her loss helped set off the Panic of 1857. The wreck was found in 1988." },
  { kind: "civil", name: "SS Edmund Fitzgerald", lat: 46.998, lon: -85.11, date: "10 November 1975", lost: "29",
    note: "The Great Lakes ore carrier sank suddenly in a November storm on Lake Superior, 17 miles from Whitefish Bay, " +
      "with no distress call. All 29 crew were lost." },
  { kind: "civil", name: "Princess Sophia", lat: 58.59, lon: -135.02, date: "25 October 1918", lost: "about 350", approx: true,
    note: "The coastal steamer ran onto Vanderbilt Reef near Juneau in a snowstorm and sat there for 40 hours before a storm drove her off. " +
      "No one aboard survived." },
  { kind: "civil", name: "MV Wilhelm Gustloff", lat: 55.0728, lon: 17.4214, date: "30 January 1945", lost: "about 9,400",
    note: "Packed with refugees and soldiers fleeing East Prussia, she was torpedoed by the Soviet submarine S-13: " +
      "the deadliest single ship sinking in history." },
  { kind: "civil", name: "MS Estonia", lat: 59.3833, lon: 21.6833, date: "28 September 1994", lost: "852",
    note: "The ferry's bow visor failed in a storm on the way from Tallinn to Stockholm and she sank within an hour: " +
      "Europe's deadliest peacetime shipwreck since the Second World War." },
  { kind: "civil", name: "MV Doña Paz", lat: 13.0, lon: 121.65, date: "20 December 1987", lost: "about 4,400", approx: true,
    note: "The overcrowded Philippine ferry collided with the tanker Vector in the Tablas Strait and burned: " +
      "the deadliest peacetime maritime disaster." },
  { kind: "civil", name: "SS Thistlegorm", lat: 27.8136, lon: 33.9208, date: "6 October 1941", lost: "9",
    note: "The British cargo ship was bombed in the Red Sea with a cargo of trucks, motorcycles and munitions, " +
      "now one of the world's best-known wreck dives." },
  { kind: "civil", name: "SS Yongala", lat: -19.3047, lon: 147.6219, date: "23 March 1911", lost: "122",
    note: "The passenger ship vanished in a cyclone off Queensland; her wreck wasn't identified until 1958." },
  { kind: "civil", name: "Endurance", lat: -68.7392, lon: -52.3297, date: "21 November 1915", lost: "none",
    note: "Shackleton's ship was crushed by the Weddell Sea ice. All 28 men survived after an epic escape; " +
      "the wreck was found, remarkably intact, 3,000 m down in 2022." },
  // Naval losses
  { kind: "naval", name: "HMCS Esquimalt", lat: 44.47, lon: -63.43, date: "16 April 1945", lost: "44", approx: true,
    note: "The minesweeper was torpedoed by U-190 off Chebucto Head, at the approaches to Halifax, and sank in about four minutes, " +
      "too fast to send a distress call: the last Canadian warship lost in the Second World War. " +
      "Her survivors clung to Carley floats for hours in the icy April water before HMCS Sarnia found them; " +
      "many of the 44 who died were lost to the cold on the floats. 27 survived. U-190 surrendered to the RCN less than a month later." },
  { kind: "naval", name: "USS Thresher", lat: 41.77, lon: -64.95, date: "10 April 1963", lost: "129", approx: true,
    note: "The nuclear submarine was lost during deep-diving trials 220 nm east of Cape Cod: the worst submarine disaster in history." },
  { kind: "naval", name: "HMS Hood", lat: 63.333, lon: -31.833, date: "24 May 1941", lost: "1,415",
    note: "The pride of the Royal Navy blew up after a shell from Bismarck reached her magazines in the Denmark Strait. " +
      "Three men survived." },
  { kind: "naval", name: "Bismarck", lat: 48.167, lon: -16.2, date: "27 May 1941", lost: "about 2,100",
    note: "Hunted down after sinking Hood, the German battleship was crippled by a torpedo from a Swordfish and sunk " +
      "by the Home Fleet 300 nm west of Brest. 114 survived." },
  { kind: "naval", name: "HMS Royal Oak", lat: 58.9289, lon: -2.9858, date: "14 October 1939", lost: "835",
    note: "The battleship was torpedoed at anchor inside Scapa Flow by U-47. The wreck is a protected war grave." },
  { kind: "naval", name: "HMT Lancastria", lat: 47.15, lon: -2.33, date: "17 June 1940", lost: "3,000 to 5,800", approx: true,
    note: "The troopship was bombed off St-Nazaire while evacuating troops and civilians from France: " +
      "Britain's worst maritime disaster." },
  { kind: "naval", name: "Scharnhorst", lat: 72.27, lon: 28.68, date: "26 December 1943", lost: "1,932", approx: true,
    note: "The German battleship was sunk off North Cape, Norway, by HMS Duke of York and her escorts. 36 survived." },
  { kind: "naval", name: "Admiral Graf Spee", lat: -34.97, lon: -56.3, date: "17 December 1939", lost: "none (scuttled)", approx: true,
    note: "After the Battle of the River Plate the 'pocket battleship' was scuttled by her crew off Montevideo." },
  { kind: "naval", name: "USS Monitor", lat: 35.0017, lon: -75.4067, date: "31 December 1862", lost: "16",
    note: "The ironclad that fought CSS Virginia at Hampton Roads foundered in a storm off Cape Hatteras." },
  { kind: "naval", name: "USS Scorpion", lat: 32.92, lon: -33.15, date: "22 May 1968", lost: "99", approx: true,
    note: "The nuclear submarine was lost southwest of the Azores on her way home to Norfolk; the cause is still debated." },
  { kind: "naval", name: "HMS Erebus", lat: 68.24, lon: -98.87, date: "about 1848", lost: "129 (whole expedition)", approx: true,
    note: "Franklin's flagship, abandoned in the ice searching for the Northwest Passage; none of the 129 men survived. " +
      "Found by Parks Canada in 2014." },
  { kind: "naval", name: "HMS Terror", lat: 68.92, lon: -98.92, date: "about 1848", lost: "129 (whole expedition)", approx: true,
    note: "The Franklin expedition's second ship, found in 2016 in Terror Bay, King William Island, remarkably well preserved." },
  { kind: "naval", name: "USS Arizona", lat: 21.3649, lon: -157.95, date: "7 December 1941", lost: "1,177",
    note: "The battleship exploded in the attack on Pearl Harbor. The wreck is a memorial and still seeps oil." },
  { kind: "naval", name: "Yamato", lat: 30.367, lon: 128.067, date: "7 April 1945", lost: "about 3,000",
    note: "The largest battleship ever built was sunk by US carrier aircraft on a one-way mission to Okinawa." },
  { kind: "naval", name: "Musashi", lat: 12.85, lon: 122.55, date: "24 October 1944", lost: "about 1,000", approx: true,
    note: "Yamato's sister was sunk in the Sibuyan Sea during the Battle of Leyte Gulf. Found in 2015, 1,000 m down." },
  { kind: "naval", name: "HMS Prince of Wales", lat: 3.56, lon: 104.475, date: "10 December 1941", lost: "327", approx: true,
    note: "Sunk with HMS Repulse by Japanese aircraft off Malaya: the first capital ships sunk at sea by air power alone." },
  { kind: "naval", name: "HMS Repulse", lat: 3.65, lon: 104.33, date: "10 December 1941", lost: "508", approx: true,
    note: "The battlecruiser was sunk alongside HMS Prince of Wales by Japanese aircraft off Malaya." },
  { kind: "naval", name: "USS Indianapolis", lat: 12.03, lon: 134.8, date: "30 July 1945", lost: "879", approx: true,
    note: "Torpedoed by I-58 after delivering parts of the Hiroshima bomb; most of the crew died in the water over four days " +
      "before being found. The wreck was located in 2017, 5,500 m down." },
  { kind: "naval", name: "ARA General Belgrano", lat: -55.4, lon: -61.53, date: "2 May 1982", lost: "323", approx: true,
    note: "The Argentine cruiser was torpedoed by the submarine HMS Conqueror during the Falklands War." },
];
const WRECK_KINDS = { civil: { l: "Shipwrecks", c: "#8e1b1b", i: "mdi:ferry" }, naval: { l: "Naval losses", c: "#2f4f8f", i: "mdi:anchor" } };

const NM = 3440.065;
const RAD = Math.PI / 180;
const TABS = [["map", "Map", "mdi:map"], ["list", "Vessels", "mdi:format-list-bulleted"], ["vessel", "Vessel", "mdi:ferry"],
  ["bridge", "Bridge", "mdi:ship-wheel"], ["port", "Port", "mdi:anchor"], ["tides", "Tides", "mdi:waves"], ["alerts", "Alerts", "mdi:bell-ring-outline"]];
const CLASSES = [
  ["mil", "Military", "mdi:shield-star", "#d4a72c"],
  ["gov", "Government", "mdi:lifebuoy", "#ff7043"],
  ["com", "Commercial", "mdi:ferry", "#4ea1ff"],
  ["svc", "Service", "mdi:ship-wheel", "#26a69a"],
  ["fish", "Fishing", "mdi:fish", "#8bc34a"],
  ["priv", "Private", "mdi:sail-boat", "#b07cf0"],
  ["other", "Other", "mdi:shape-outline", "#9e9e9e"],
  ["unk", "Unknown", "mdi:help-circle-outline", "#7a7a7a"],
];
const CLASS = Object.fromEntries(CLASSES.map(([k, l, i, c]) => [k, { k, l, i, c }]));
const STATUS = {
  0: "Under way", 1: "At anchor", 2: "Not under command", 3: "Restricted manoeuvrability", 4: "Constrained by draught", 5: "Moored",
  6: "Aground", 7: "Fishing", 8: "Sailing", 11: "Towing astern", 12: "Pushing ahead", 14: "AIS-SART",
};

// The Port tab's ship types: [key, label, icon, colour].
const PT_GROUPS = [["cargo", "Cargo", "mdi:ferry", "#4ea1ff"], ["tanker", "Tankers", "mdi:water", "#e8973a"], ["cruise", "Cruise", "mdi:ship-wheel", "#e05297"],
  ["passenger", "Ferries", "mdi:sail-boat", "#26a69a"], ["navy", "Navy", "mdi:shield-star", "#d4a72c"], ["gov", "Government", "mdi:lifebuoy", "#ff7043"], ["other", "Other", "mdi:shape-outline", "#9e9e9e"]];
const PT_GROUP = Object.fromEntries(PT_GROUPS.map((g) => [g[0], g]));
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
// A length of time: "45 min", "5 h 20 min", "2 d 4 h".
function dur(ms) {
  if (!(ms > 0)) return "–";
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `${Math.floor(m / 1440)} d${Math.round((m % 1440) / 60) ? ` ${Math.round((m % 1440) / 60)} h` : ""}`;
}
const portName = (p) => (p ? (p.name ? `${p.name}${p.cc ? ` ${p.cc}` : ""}` : p.text || p.code || "") : "");
const shortBerth = (n) => String(n || "").replace(/^Stopped near .*/, "Elsewhere");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v.toLocaleString([], { maximumFractionDigits: d, minimumFractionDigits: d }) : "–");
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (b) => COMPASS[Math.round((((b % 360) + 360) % 360) / 22.5) % 16];
const flagEmoji = (cc) => (cc && cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
let regionNames = null;
function country(cc) {
  try {
    regionNames ||= new Intl.DisplayNames(["en"], { type: "region" });
    return cc ? regionNames.of(cc) : "";
  } catch (e) {
    return cc;
  }
}
function ago(s) {
  if (s === null || s === undefined) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}
// Reported ETA (UTC month/day/hour/minute, no year) -> Date, this year or next.
function etaDate(e) {
  if (!e) return null;
  const now = new Date();
  let d = new Date(Date.UTC(now.getUTCFullYear(), e.m - 1, e.d, e.h, e.min));
  if (d - now < -180 * 86400000) d = new Date(Date.UTC(now.getUTCFullYear() + 1, e.m - 1, e.d, e.h, e.min));
  return d;
}
function destPoint(lat, lon, brg, d) {
  const δ = d / NM, θ = brg * RAD, φ1 = lat * RAD, λ1 = lon * RAD;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [φ2 / RAD, λ2 / RAD];
}
function distNm(la1, lo1, la2, lo2) {
  const dl = (la2 - la1) * RAD, dn = (lo2 - lo1) * RAD;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(dn / 2) ** 2;
  return 2 * NM * Math.asin(Math.min(1, Math.sqrt(h)));
}
function bearing(la1, lo1, la2, lo2) {
  const y = Math.sin((lo2 - lo1) * RAD) * Math.cos(la2 * RAD);
  const x = Math.cos(la1 * RAD) * Math.sin(la2 * RAD) - Math.sin(la1 * RAD) * Math.cos(la2 * RAD) * Math.cos((lo2 - lo1) * RAD);
  return ((Math.atan2(y, x) / RAD) + 360) % 360;
}
const mx = (lon) => (lon + 180) / 360;
const my = (lat) => {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * RAD);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const unx = (x) => x * 360 - 180;
const uny = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD);

async function getJSON(url, opt = {}, ms = 8000) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(to);
  }
}

// Hull pointing up (bow at -y), for moving vessels; stationary ones are drawn as dots.
const HULL = "M0,-11C2.6,-7 3.6,-3 3.6,1L3.6,9L-3.6,9L-3.6,1C-3.6,-3 -2.6,-7 0,-11Z";

class ShipsCard extends HTMLElement {
  setConfig(config) {
    this._config = { ...DEFAULTS, ...(config || {}) };
    if (!Array.isArray(this._config.monitor)) this._config.monitor = this._config.monitor ? [this._config.monitor] : [];
    if (!this._config.monitor.length) throw new Error("ships-card: set `monitor` (the ais-monitor URL)");
    const get = (k, d) => {
      try {
        return localStorage.getItem("ships-card:" + k) ?? d;
      } catch (e) {
        return d;
      }
    };
    this._tab = get("tab", "map");
    if (this._tab === "bridge") this._tab = "map"; // Cesium only loads when asked for
    this._loc = get("loc", "");
    this._labels = get("labels", "1") === "1";
    this._sat = get("sat", "1") === "1"; // satellite basemap (the default; the button switches to the gray map, remembered)
    this._sort = get("sort", "dist");
    this._sortDir = Number(get("sortdir", "1"));
    this._listCls = get("listcls", "all");
    this._fCls = new Set(get("mapcls", "").split(",").filter(Boolean));
    this._wrecks = new Set(get("wrecks", "civil,naval").split(",").filter(Boolean)); // wreck kinds shown on the map
    this._vessels = [];
    this._view = null;
  }

  static getStubConfig() {
    return { monitor: ["http://192.168.1.20:7110"] };
  }
  getCardSize() {
    return 12;
  }
  getGridOptions() {
    return { columns: "full", min_columns: 6, rows: "auto" };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    const dark = !!hass.themes?.darkMode;
    if (dark !== this._dark) {
      this._dark = dark;
      this._tiles?.clear();
      if (this.$("tiles")) this.$("tiles").innerHTML = "";
      this._renderMap();
    }
  }

  connectedCallback() {
    if (!this._built && this._config) this._build();
    this._start();
    if (!this._ro) this._ro = new ResizeObserver(() => this._renderMap());
    if (this._built) this._ro.observe(this.$("map"));
  }
  disconnectedCallback() {
    this._closeBridge();
    if (this._sdrP?.listener.on) this._sdrP.listener.stop(); // off the dashboard: the receiver goes back
    for (const t of this._timers || []) clearInterval(t);
    this._timers = [];
    this._ro?.disconnect();
  }
  $(id) {
    return this.shadowRoot.getElementById(id);
  }
  _save(k, v) {
    try {
      localStorage.setItem("ships-card:" + k, String(v));
    } catch (e) {}
  }

  // ---- data ----------------------------------------------------------------------------------

  async _mon(path, opt = {}) {
    if (this._monToken) opt = { ...opt, headers: { ...opt.headers, Authorization: `Bearer ${this._monToken}` } };
    const all = this._config.monitor;
    const urls = this._base ? [this._base, ...all.filter((u) => u !== this._base)] : all;
    let err;
    for (const u of urls) {
      try {
        const d = await getJSON(u.replace(/\/$/, "") + path, opt, 6000);
        this._base = u;
        return d;
      } catch (e) {
        err = e;
      }
    }
    this._base = null;
    throw err;
  }

  _start() {
    if (this._timers?.length) return;
    const every = (fn, ms) => {
      fn();
      return setInterval(() => document.visibilityState === "visible" && fn(), ms);
    };
    this._timers = [every(() => this._loadStatus(), 30000), every(() => this._poll(), Math.max(5, this._config.refresh) * 1000),
      setInterval(() => document.visibilityState === "visible" && this._tab === "port" && !this._ptAt && this._loadPortTab(), 60000)];
  }

  // Guest or owner: with ADMIN_PASSWORD set on the monitor, only a signed-in owner sees the alert settings and can edit
  // the saved locations. An older monitor without /api/auth is open to everyone.
  async _loadAuth() {
    if (this._monToken === undefined || !this._hass) this._monToken = this._config.monitor_token || (await this._pref("monitor_token"));
    this._auth = await this._mon("/api/auth").catch((e) => (/HTTP 404/.test(e.message) ? { required: false, admin: true } : Promise.reject(e)));
    return this._auth;
  }

  async _loadStatus() {
    try {
      [this._status] = await Promise.all([this._mon("/api/status"), this._loadAuth()]);
      this._err = null;
    } catch (e) {
      this._err = e.message || String(e);
    }
    this._renderHead();
  }

  // The chosen location: one of the monitor's LOCATIONS, or a point picked with "Centre of map".
  _center() {
    const locs = this._status?.locations || [];
    if (this._loc.startsWith("pt:")) {
      const [lat, lon] = this._loc.slice(3).split(",").map(Number);
      if (Number.isFinite(lat)) return { name: "Map centre", lat, lon };
    }
    return locs.find((l) => l.name === this._loc) || locs[0] || null;
  }

  async _poll() {
    if (!this._status) await this._loadStatus();
    const c = this._center();
    const q = c ? `?lat=${c.lat}&lon=${c.lon}&n=${this._config.n}` : `?n=${this._config.n}`;
    try {
      const d = await this._mon("/api/vessels" + q);
      this._vessels = d.vessels;
      this._total = d.total;
      this._err = null;
      this._index();
      if (this._sel) await this._loadSel();
      this._loadView(true);
      this._bridge?.setData(this._bridgeList(), this._sel);
    } catch (e) {
      this._err = e.message || String(e);
    }
    this._renderAll();
  }

  // Everything we have: the map view's vessels and the closest list (the list wins, it has the same fields).
  _index() {
    this._byMmsi = new Map([...(this._viewVessels || []), ...this._vessels].map((v) => [v.mmsi, v]));
  }

  // Vessels in the current map view (the monitor thins them when zoomed far out).
  _bbox() {
    const v = this._view || this._defaultView(), [w, h] = this._size();
    if (!v || !w) return null;
    const S = 256 * 2 ** v.z, wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
    const s = uny(Math.min(1, v.y + h / 2 / S)), n = uny(Math.max(0, v.y - h / 2 / S));
    if (w / S >= 1) return [s, -180, n, 180];
    return [s, wrap(unx(v.x - w / 2 / S)), n, wrap(unx(v.x + w / 2 / S))];
  }
  async _loadView(force) {
    const b = this._bbox();
    if (!b) return;
    const key = b.map((x) => x.toFixed(3)).join(",");
    if (!force && key === this._viewKey) return;
    this._viewKey = key;
    const c = this._center();
    try {
      const d = await this._mon(`/api/vessels?bbox=${key}&limit=1500${this._sel ? `&sel=${this._sel}` : ""}${c ? `&lat=${c.lat}&lon=${c.lon}` : ""}`);
      if (key !== this._viewKey) return; // moved on meanwhile
      this._viewVessels = d.vessels;
      this._viewTotal = d.total;
      this._index();
      this._renderMap();
    } catch (e) {}
  }
  _scheduleView() {
    clearTimeout(this._viewTimer);
    this._viewTimer = setTimeout(() => this._loadView(), 350);
  }

  async _loadSel() {
    const c = this._center();
    try {
      this._selData = await this._mon(`/api/vessel/${this._sel}${c ? `?lat=${c.lat}&lon=${c.lon}` : ""}`);
    } catch (e) {}
  }

  // ---- UI ------------------------------------------------------------------------------------

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const c = this._config;
    this.shadowRoot.innerHTML = `
      <style>
        :host { --sh-good: var(--success-color, #3fb68b); --sh-warn: var(--warning-color, #e5a93a); --sh-bad: var(--error-color, #e5534b);
                --sh-h: ${c.map_height ? Number(c.map_height) + "px" : "max(440px, calc(100vh - 230px))"}; }
        ha-card { padding: 16px; overflow: hidden; }
        .head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .title { display: flex; align-items: center; gap: 8px; font-size: 1.25em; font-weight: 500; }
        .title ha-icon { color: var(--primary-color); }
        .pill { font-size: .8em; padding: 3px 10px; border-radius: 999px; font-weight: 600; white-space: nowrap; }
        .pill.ok { background: color-mix(in srgb, var(--sh-good) 18%, transparent); color: var(--sh-good); }
        .pill.warn { background: color-mix(in srgb, var(--sh-warn) 18%, transparent); color: var(--sh-warn); }
        .pill.bad { background: color-mix(in srgb, var(--sh-bad) 18%, transparent); color: var(--sh-bad); }
        .pill.dim { background: var(--secondary-background-color); color: var(--secondary-text-color); font-weight: 500; }
        .meta { margin-left: auto; font-size: .78em; color: var(--secondary-text-color); display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        select.loc { font: inherit; font-size: .85em; padding: 4px 8px; border-radius: 999px; border: 1px solid var(--divider-color);
                     background: var(--card-background-color, #fff); color: var(--primary-text-color); cursor: pointer; }
        .dd-wrap { position: relative; }
        input.q { font: inherit; font-size: .85em; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--divider-color);
                  background: var(--card-background-color, #fff); color: var(--primary-text-color); width: 180px; }
        .dd { position: absolute; top: calc(100% + 4px); left: 0; min-width: 320px; max-width: min(460px, 90vw); max-height: 320px; overflow: auto; z-index: 5;
              background: var(--card-background-color, #fff); border-radius: 10px; box-shadow: var(--ha-card-box-shadow, 0 2px 10px rgba(0,0,0,.3)); }
        .dd:empty { display: none; }
        .dd button { display: block; width: 100%; text-align: left; border: none; background: transparent; color: var(--primary-text-color); font: inherit;
                     font-size: .85em; padding: 7px 10px; cursor: pointer; border-bottom: 1px solid var(--divider-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .dd button:hover { background: color-mix(in srgb, var(--primary-color) 12%, transparent); }
        .locpanel { display: none; margin-top: 12px; background: var(--secondary-background-color); border-radius: 12px; padding: 10px 12px; }
        .locpanel.on { display: block; }
        .lph { display: flex; align-items: center; gap: 10px; font-size: .9em; margin-bottom: 6px; }
        .lph .muted { font-size: .85em; } .lph ha-icon { margin-left: auto; cursor: pointer; color: var(--secondary-text-color); --mdc-icon-size: 18px; }
        .lplist { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0 16px; }
        .lprow { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--divider-color); font-size: .88em; }
        .lprow ha-icon { --mdc-icon-size: 18px; } .lprow .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .lprow .btn { padding: 3px 6px; }
        .lpadd { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
        .lpadd .grow { flex: 1; min-width: 240px; }
        .tabs { display: flex; gap: 2px; padding: 3px; border-radius: 999px; background: var(--secondary-background-color); margin: 12px 0; width: fit-content; max-width: 100%; overflow-x: auto; }
        .tabs button { border: none; background: transparent; color: var(--secondary-text-color); font: inherit; font-size: .88em; padding: 6px 14px;
                       border-radius: 999px; cursor: pointer; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
        .tabs button ha-icon { --mdc-icon-size: 18px; }
        .tabs button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
        .tabs .n { font-size: .8em; opacity: .8; }
        .pane { display: none; } .pane.on { display: block; }
        .muted { color: var(--secondary-text-color); }
        .good { color: var(--sh-good); } .warn { color: var(--sh-warn); } .bad { color: var(--sh-bad); }
        a { color: var(--primary-color); }

        .map { position: relative; height: var(--sh-h); border-radius: 12px; overflow: hidden; background: var(--secondary-background-color);
               touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
        .map.drag { cursor: grabbing; }
        #tiles { position: absolute; inset: 0; z-index: 0; }
        #tiles img { position: absolute; left: 0; top: 0; pointer-events: none; }
        #ov { position: absolute; inset: 0; width: 100%; height: 100%; }
        .ring { fill: none; stroke: var(--sh-ring); stroke-width: 1.2; }
        .ringl { fill: var(--sh-ring-t); font-size: 11px; font-weight: 600; paint-order: stroke; stroke: var(--sh-halo); stroke-width: 3px; }
        .lbl { font-size: 11px; font-weight: 600; fill: var(--sh-text); paint-order: stroke; stroke: var(--sh-halo); stroke-width: 3px; stroke-linejoin: round; }
        .lbl2 { font-size: 10px; font-weight: 500; fill: var(--sh-text2); paint-order: stroke; stroke: var(--sh-halo); stroke-width: 3px; }
        .selring { fill: none; stroke: var(--primary-color); stroke-width: 2; }
        .trk { fill: none; stroke: var(--primary-color); stroke-width: 2.2; stroke-dasharray: 4 3; opacity: .85; }
        .ctrls { position: absolute; top: 10px; right: 10px; display: flex; flex-direction: column; gap: 6px; }
        .ctrls button { width: 34px; height: 34px; border-radius: 10px; border: 1px solid var(--divider-color); cursor: pointer; position: relative;
               background: var(--card-background-color, #fff); color: var(--primary-text-color); display: flex; align-items: center; justify-content: center; padding: 0; }
        .ctrls button ha-icon { --mdc-icon-size: 20px; }
        .ctrls button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
        .ctrls .badge { position: absolute; top: -4px; right: -4px; min-width: 16px; height: 16px; border-radius: 8px; background: var(--sh-warn); color: #000;
                        font-size: 10px; font-weight: 700; display: none; align-items: center; justify-content: center; padding: 0 3px; }
        .ctrls .badge.on { display: flex; }
        .legend { position: absolute; left: 10px; bottom: 10px; background: color-mix(in srgb, var(--card-background-color, #fff) 88%, transparent);
                  border-radius: 8px; padding: 6px 8px; font-size: 10px; color: var(--secondary-text-color); display: flex; flex-wrap: wrap; gap: 4px 10px; max-width: calc(100% - 160px); }
        .legend span { display: inline-flex; align-items: center; gap: 4px; }
        .legend i { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
        .attr { position: absolute; right: 6px; bottom: 4px; font-size: 9px; color: var(--secondary-text-color);
                background: color-mix(in srgb, var(--card-background-color, #fff) 70%, transparent); padding: 1px 4px; border-radius: 4px; }
        .attr a { color: inherit; }
        .pop, .fpanel { position: absolute; top: 10px; background: var(--card-background-color, #fff); border-radius: 12px; z-index: 2;
               box-shadow: var(--ha-card-box-shadow, 0 2px 10px rgba(0,0,0,.25)); padding: 10px 12px; display: none; cursor: default; }
        .pop { left: 10px; width: min(310px, calc(100% - 70px)); max-height: calc(100% - 20px); overflow: auto; box-sizing: border-box; }
        .fpanel { right: 56px; width: min(300px, calc(100% - 76px)); }
        .pop.on, .fpanel.on { display: block; }
        .pop .nm { font-size: 1.1em; font-weight: 600; display: flex; align-items: center; gap: 8px; }
        .pop .x { margin-left: auto; cursor: pointer; color: var(--secondary-text-color); --mdc-icon-size: 18px; }
        .pop .lmnote { font-size: .85em; line-height: 1.4; margin: 0 0 8px; }
        .pop .sub { font-size: .82em; color: var(--secondary-text-color); margin: 2px 0 6px; }
        .kv { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 8px; font-size: .78em; }
        .kv b { display: block; font-size: 1.12em; font-variant-numeric: tabular-nums; }
        .kv span { color: var(--secondary-text-color); }
        .acts { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
        .btn { border: 1px solid var(--divider-color); background: var(--card-background-color, #fff); color: var(--primary-text-color); font: inherit; font-size: .82em;
               padding: 5px 10px; border-radius: 10px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; text-decoration: none; }
        .btn.pri { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
        .btn ha-icon { --mdc-icon-size: 16px; }
        .ctag { display: inline-flex; align-items: center; gap: 4px; font-size: .74em; font-weight: 600; padding: 2px 8px 2px 6px; border-radius: 999px;
                color: var(--c); background: color-mix(in srgb, var(--c) 16%, transparent); white-space: nowrap; vertical-align: middle; }
        .ctag ha-icon { --mdc-icon-size: 14px; }
        .chips { display: flex; gap: 6px; flex-wrap: wrap; }
        .chips button { border: 1px solid var(--divider-color); background: transparent; color: var(--primary-text-color); font: inherit; font-size: .8em;
                        padding: 4px 10px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
        .chips button ha-icon { --mdc-icon-size: 15px; color: var(--c); }
        .chips button.on { border-color: var(--c, var(--primary-color)); background: color-mix(in srgb, var(--c, var(--primary-color)) 18%, transparent); }
        .chips .n { color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
        .chips button:disabled { opacity: .45; cursor: default; }
        .fpanel h5 { margin: 4px 0 8px; font-size: .72em; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--secondary-text-color); display: flex; }
        .fpanel h5 a { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: 400; cursor: pointer; }
        .fnote { font-size: .75em; color: var(--secondary-text-color); margin-top: 8px; }

        .scroll { overflow: auto; max-height: var(--sh-h); margin-top: 10px; border-radius: 12px; background: var(--secondary-background-color); }
        table { width: 100%; border-collapse: collapse; font-size: .85em; }
        th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--divider-color); white-space: nowrap; }
        th { color: var(--secondary-text-color); font-weight: 500; position: sticky; top: 0; background: var(--secondary-background-color); cursor: pointer; z-index: 1; }
        th.r, td.r { text-align: right; font-variant-numeric: tabular-nums; }
        th.on { color: var(--primary-color); }
        tbody tr { cursor: pointer; }
        tbody tr:hover { background: color-mix(in srgb, var(--primary-color) 8%, transparent); }
        tbody tr.sel { background: color-mix(in srgb, var(--primary-color) 16%, transparent); }
        tbody tr.stale td { opacity: .55; }
        td.pin, th.pin { width: 30px; padding: 2px 0 2px 6px; }
        td.pin button { border: none; background: transparent; color: var(--primary-color); cursor: pointer; padding: 3px; border-radius: 8px; display: flex; }
        td.pin button:hover { background: color-mix(in srgb, var(--primary-color) 18%, transparent); }
        td.pin ha-icon { --mdc-icon-size: 20px; }
        .fl { font-size: 1.15em; margin-right: 6px; }

        .vhead { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
        .vflag { font-size: 3.2em; line-height: 1; }
        .vname { font-size: 1.9em; font-weight: 600; line-height: 1.1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .vname .ctag { font-size: .42em; } .vname .pill { font-size: .42em; }
        .vphoto { margin-top: 12px; }
        .vphoto:empty { display: none; }
        /* The whole photo, scaled to fit (no cropping: the hull and the masts both matter), centred. */
        .vphoto > a { display: block; text-align: center; }
        .vphoto img { display: inline-block; max-width: 100%; max-height: 380px; width: auto; height: auto; vertical-align: top; border-radius: 10px; }
        .vphoto .cap { font-size: .75em; color: var(--secondary-text-color); margin-top: 4px; }
        .vphoto .cap a { color: inherit; }
        .vsub { font-size: .9em; color: var(--secondary-text-color); margin-top: 3px; }
        .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin-top: 12px; }
        .tile { background: var(--secondary-background-color); border-radius: 12px; padding: 9px 11px; min-width: 0; }
        .tile .l { font-size: .78em; color: var(--secondary-text-color); }
        .tile .v { font-size: 1.3em; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .tile .v small { font-size: .55em; font-weight: 500; color: var(--secondary-text-color); margin-left: 2px; }
        .tile .s { font-size: .72em; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .panel { background: var(--secondary-background-color); border-radius: 12px; padding: 10px 12px; margin-top: 10px; }
        .panel h4 { margin: 0 0 6px; font-size: .75em; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--secondary-text-color); }
        .ch svg { display: block; width: 100%; }
        .ch .grid { stroke: var(--divider-color); stroke-width: 1; }
        .ch .ax { fill: var(--secondary-text-color); font-size: 10px; }
        .empty { padding: 30px 10px; text-align: center; color: var(--secondary-text-color); }
        .picks { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-top: 14px; }
        .agrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
        .agrid .panel { margin-top: 10px; }
        .arow { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--divider-color); flex-wrap: wrap; font-size: .9em; }
        .arow:last-child { border-bottom: none; }
        .arow .grow { flex: 1; min-width: 160px; }
        .arow .sub { font-size: .8em; color: var(--secondary-text-color); }
        .arow input[type=number] { width: 64px; font: inherit; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--divider-color);
          background: var(--card-background-color, #fff); color: var(--primary-text-color); }
        input.tg { appearance: none; -webkit-appearance: none; width: 38px; height: 22px; border-radius: 999px; background: var(--divider-color);
          position: relative; cursor: pointer; flex: none; margin: 0; transition: background .15s; }
        input.tg::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: left .15s; }
        input.tg:checked { background: var(--primary-color); } input.tg:checked::after { left: 19px; }
        label.arow { cursor: pointer; }
        .listbar { margin-top: 10px; font-size: .8em; color: var(--secondary-text-color); }

        /* Port */
        #p-port { --ap-arr: var(--primary-color); --ap-dep: #e8973a; }
        .seg { display: flex; gap: 2px; padding: 2px; border-radius: 999px; background: var(--secondary-background-color); width: fit-content; }
        .seg button { border: none; background: transparent; color: var(--secondary-text-color); font: inherit; font-size: .8em; padding: 4px 11px; border-radius: 999px; cursor: pointer; }
        .seg button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
        .aphead { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
        .aprow, .apfilter { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
        .apnav { display: flex; gap: 6px; align-items: center; font-size: .88em; }
        .apnav span { min-width: 150px; text-align: center; font-weight: 500; }
        .apnav .btn[disabled] { opacity: .35; cursor: default; }
        .apfilter input[type=search] { flex: 1; min-width: 180px; max-width: 320px; }
        .apfilter input, .apfilter select { font: inherit; font-size: .85em; padding: 5px 9px; border-radius: 10px; border: 1px solid var(--divider-color);
          background: var(--card-background-color, #fff); color: var(--primary-text-color); max-width: 260px; }
        .apscroll { overflow: auto; max-height: 360px; }
        .apscroll th { cursor: default; }
        .apscroll .cl, .apscroll tr.cl td { cursor: pointer; }
        .apscroll tr.cl:hover td { background: color-mix(in srgb, var(--primary-color) 10%, transparent); }
        .apscroll tr.on td { background: color-mix(in srgb, var(--primary-color) 18%, transparent); }
        .apshare { display: inline-block; height: 6px; border-radius: 3px; background: var(--primary-color); opacity: .7; vertical-align: 1px; }
        .apdir { --mdc-icon-size: 18px; } .apdir.arr { color: var(--ap-arr); } .apdir.dep { color: var(--ap-dep); }
        .apkey { display: inline-flex; gap: 10px; margin-left: 10px; font-weight: 400; text-transform: none; letter-spacing: 0; }
        .apkey i, .ptkey i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 4px; vertical-align: -1px; }
        .apchart svg { display: block; width: 100%; }
        .apchart .ax { fill: var(--secondary-text-color); font-size: 10px; } .apchart .grid { stroke: var(--divider-color); }
        .apchart rect[data-pt] { cursor: pointer; } .apchart rect:hover { opacity: .8; }
        .apdays { display: inline-flex; gap: 2px; } .apdays b { width: 15px; height: 15px; border-radius: 4px; font-size: .68em; display: inline-grid; place-items: center;
          background: var(--divider-color); color: var(--secondary-text-color); font-weight: 600; }
        .apdays b.on { background: var(--primary-color); color: var(--text-primary-color, #fff); }
        .est { color: var(--secondary-text-color); }
        .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; margin-top: 10px; }
        .grid2 .panel { margin-top: 0; }
        .fchips { display: flex; flex-wrap: wrap; gap: 6px; }
        .fchips button { border: 1px solid var(--divider-color); background: transparent; color: var(--primary-text-color); font: inherit; font-size: .8em;
          padding: 4px 10px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
        .fchips button ha-icon { --mdc-icon-size: 15px; color: var(--c); }
        .fchips button .n { color: var(--secondary-text-color); }
        .ptinfo { --mdc-icon-size: 15px; color: var(--secondary-text-color); cursor: pointer; vertical-align: -2px; margin-left: 2px; opacity: .6; } .ptinfo:hover { opacity: 1; color: var(--primary-color); }
        .ptnow { font-size: .8em; font-weight: 600; padding: 1px 7px; border-radius: 999px; color: #43a047; background: color-mix(in srgb, #43a047 18%, transparent); }
        .ptkey { display: flex; gap: 12px; flex-wrap: wrap; font-size: .78em; color: var(--secondary-text-color); margin: 4px 0 8px; }
        .ptkey i.ok, .ptc.ok { background: color-mix(in srgb, #43a047 30%, transparent); } .ptkey i.miss, .ptc.miss { background: var(--divider-color); }
        .ptkey i.pre { border: 1px dashed var(--divider-color); } .ptc.pre { border: 1px dashed var(--divider-color); color: var(--secondary-text-color); }
        .ptkey i.xtra, .ptc.xtra { background: color-mix(in srgb, #e8973a 35%, transparent); }
        .ptmonth { margin-top: 10px; } .ptmonth .mh { font-weight: 600; font-size: .9em; margin-bottom: 4px; }
        .ptcal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
        .ptcal .wd { font-size: .7em; color: var(--secondary-text-color); text-align: center; }
        .ptday { min-height: 46px; border-radius: 8px; background: var(--card-background-color, #fff); padding: 2px 3px; font-size: .68em; overflow: hidden; }
        .ptday.off { background: transparent; } .ptday.today { outline: 2px solid var(--primary-color); }
        .ptday .dn { color: var(--secondary-text-color); font-size: .95em; }
        .ptc { border-radius: 4px; padding: 0 3px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ptc[data-pt] { cursor: pointer; }
      </style>
      <ha-card>
        <div class="head">
          <div class="title"><ha-icon icon="mdi:ferry"></ha-icon><span>${esc(c.title)}</span></div>
          <span class="pill dim" id="state">Connecting…</span>
          <select class="loc" id="loc" title="Closest vessels to"></select>
          <div class="dd-wrap"><input class="q" id="vq" placeholder="Find a vessel…" autocomplete="off"><div class="dd" id="vres"></div></div>
          <span class="meta" id="meta"></span>
        </div>
        <div class="locpanel" id="locpanel"></div>
        <div class="tabs" id="tabs">${TABS.map(([k, l, i]) => `<button data-t="${k}"><ha-icon icon="${i}"></ha-icon><span>${l}</span><span class="n" id="n-${k}"></span></button>`).join("")}</div>
        <div class="pane" id="p-map">
          <div class="map" id="map">
            <div id="tiles"></div>
            <svg id="ov"></svg>
            <div class="ctrls">
              <button id="zin" title="Zoom in"><ha-icon icon="mdi:plus"></ha-icon></button>
              <button id="zout" title="Zoom out"><ha-icon icon="mdi:minus"></ha-icon></button>
              <button id="home" title="Back to the location"><ha-icon icon="mdi:crosshairs-gps"></ha-icon></button>
              <button id="lbl" title="Labels"><ha-icon icon="mdi:label-outline"></ha-icon></button>
              <button id="sat" title="Satellite"><ha-icon icon="mdi:satellite-variant"></ha-icon></button>
              <button id="flt" title="Filter by class"><ha-icon icon="mdi:filter-variant"></ha-icon><span class="badge" id="fbadge"></span></button>
            </div>
            <div class="pop" id="pop"></div>
            <div class="fpanel" id="fpanel"></div>
            <div class="legend">${CLASSES.slice(0, 6).map(([, l, , col]) => `<span><i style="background:${col}"></i>${l}</span>`).join("")}<span>● stopped</span><span>▲ moving</span><span id="inview"></span></div>
            <div class="attr">AIS: <a id="aisp" href="https://openwaters.io/ais/" target="_blank" rel="noreferrer">Open Waters</a> · Esri, Maxar, Earthstar Geographics, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></div>
          </div>
        </div>
        <div class="pane" id="p-list">
          <div class="chips" id="lchips"></div>
          <div class="scroll"><table><thead id="lhead"></thead><tbody id="lbody"></tbody></table></div>
          <div class="listbar" id="lfoot"></div>
        </div>
        <div class="pane" id="p-vessel"><div id="vessel"></div></div>
        <div class="pane" id="p-bridge"><div id="bridge"></div></div>
        <div class="pane" id="p-port"><div id="ptctl"></div><div id="pt"></div></div>
        <div class="pane" id="p-tides"><div id="tides" style="padding:12px 4px"></div></div>
        <div class="pane" id="p-alerts"><div id="alerts"></div></div>
      </ha-card>`;

    this.$("tabs").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-t]");
      if (b) this._setTab(b.dataset.t);
    });
    this.$("loc").addEventListener("change", (e) => {
      let v = e.target.value;
      if (v === "__manage") {
        this._locOpen = true;
        this._renderLocPanel();
        this._renderHead(true);
        return;
      }
      if (v === "__map") {
        const vw = this._view || this._defaultView();
        v = vw ? `pt:${uny(vw.y).toFixed(4)},${unx(vw.x).toFixed(4)}` : "";
      }
      this._loc = v;
      this._save("loc", v);
      this._view = null;
      this._poll();
      this._tidesEl?.showPlace(this._center()); // the Tides tab follows the location
    });
    // Vessel search.
    this.$("vq").addEventListener("input", (e) => {
      clearTimeout(this._vqTimer);
      const q = e.target.value.trim();
      this._vqTimer = setTimeout(async () => {
        if (q.length < 2) return (this.$("vres").innerHTML = "");
        const c = this._center();
        try {
          const r = await this._mon(`/api/search?q=${encodeURIComponent(q)}${c ? `&lat=${c.lat}&lon=${c.lon}` : ""}`);
          this._vqRes = r;
          this.$("vres").innerHTML = r.map((v, i) => `<button data-i="${i}"><span class="fl">${flagEmoji(v.flag)}</span><b>${esc(v.name || v.mmsi)}</b> <span class="muted">${esc([v.sub && v.sub !== CLASS[v.cls]?.l ? v.sub : v.typeLabel, country(v.flag), v.dist != null ? `${num(v.dist, 0)} nm away` : ""].filter(Boolean).join(" · "))}</span></button>`).join("") || `<div class="muted" style="padding:8px">No vessel found</div>`;
        } catch (err) {}
      }, 300);
    });
    this.$("vres").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (!b) return;
      const v = this._vqRes[Number(b.dataset.i)];
      this.$("vres").innerHTML = "";
      this.$("vq").value = "";
      this._locate(v.mmsi, v);
    });
    this.$("locpanel").addEventListener("click", (e) => this._locClick(e));
    this.$("locpanel").addEventListener("input", (e) => {
      if (e.target.id !== "pq") return;
      clearTimeout(this._pqTimer);
      const q = e.target.value.trim();
      this._pqTimer = setTimeout(() => this._placeSearch(q), 400);
    });
    this.$("zin").addEventListener("click", () => this._zoomBy(1));
    this.$("zout").addEventListener("click", () => this._zoomBy(-1));
    this.$("home").addEventListener("click", () => {
      this._view = null;
      this._renderMap();
    });
    this.$("lbl").addEventListener("click", () => {
      this._labels = !this._labels;
      this._save("labels", this._labels ? 1 : 0);
      this._renderMap();
    });
    this.$("sat").addEventListener("click", () => {
      this._sat = !this._sat;
      this._save("sat", this._sat ? 1 : 0);
      if (this._view) this._view.z = Math.min(this._view.z, this._maxZ());
      this._renderMap();
    });
    this.$("flt").addEventListener("click", () => {
      this._fOpen = !this._fOpen;
      this._renderMap();
    });
    this.$("fpanel").addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      if (b.dataset.f === "reset") this._fCls.clear();
      else if (b.dataset.f === "close") this._fOpen = false;
      else if (b.dataset.f === "wreck") {
        this._wrecks.has(b.dataset.v) ? this._wrecks.delete(b.dataset.v) : this._wrecks.add(b.dataset.v);
        this._save("wrecks", [...this._wrecks].join(","));
        this._lm = null;
        this._renderMap();
        return;
      }
      else this._fCls.has(b.dataset.v) ? this._fCls.delete(b.dataset.v) : this._fCls.add(b.dataset.v);
      this._save("mapcls", [...this._fCls].join(","));
      this._renderMap();
    });
    this.$("lchips").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-c]");
      if (!b) return;
      this._listCls = b.dataset.c === this._listCls ? "all" : b.dataset.c;
      this._save("listcls", this._listCls);
      this._renderList();
    });
    this.$("lhead").addEventListener("click", (e) => {
      const th = e.target.closest("th[data-k]");
      if (!th) return;
      if (this._sort === th.dataset.k) this._sortDir = -this._sortDir;
      else {
        this._sort = th.dataset.k;
        this._sortDir = ["sog", "len"].includes(th.dataset.k) ? -1 : 1;
      }
      this._save("sort", this._sort);
      this._save("sortdir", this._sortDir);
      this._renderList();
    });
    this.$("lbody").addEventListener("click", (e) => {
      if (e.target.closest("[data-act]")) return;
      const tr = e.target.closest("tr[data-m]");
      if (!tr) return;
      this._select(Number(tr.dataset.m));
      this._setTab("vessel");
    });
    this.shadowRoot.addEventListener("click", (e) => {
      const a = e.target.closest("[data-act]");
      if (!a) return;
      const act = a.dataset.act;
      if (act === "details") this._setTab("vessel");
      else if (act === "bridge") this._setTab("bridge");
      else if (act === "close") this._select(null);
      else if (act === "locate") this._locate(Number(a.dataset.m));
      else if (act === "pick") this._select(Number(a.dataset.m));
      else if (act === "login") this._signIn(this.$("login-pw").value);
      else if (act === "logout") this._signOut();
      else if (act === "test") {
        a.disabled = true;
        this._mon("/api/test-alert", { method: "POST" }).then(() => this._loadAlerts(), () => {}).finally(() => (a.disabled = false));
      } else if ((act === "watch" || act === "unwatch") && this._settings) {
        const m = Number(a.dataset.m), cur = this._settings.watch || [];
        const on = cur.some((w) => w.mmsi === m);
        const v = this._byMmsi?.get(m) || (this._sel === m ? this._selData : null);
        const next = on ? cur.filter((w) => w.mmsi !== m) : [...cur, { mmsi: m, name: v?.name || a.dataset.n || "" }];
        this._settings = { ...this._settings, watch: next }; // show it straight away
        this._renderVessel();
        this._saveSettings({ watch: next }).then(() => this._renderVessel());
      } else if (act === "harbour" && this._settings) {
        const h = a.dataset.h, cur = this._settings.harbours || [];
        this._saveSettings({ harbours: cur.includes(h) ? cur.filter((x) => x !== h) : [...cur, h] });
      } else if (act === "route" && this._settings) {
        // How ship or tide alerts go out: Home Assistant, ntfy, email.
        const tides = a.dataset.g === "tides", r = a.dataset.r, cur = (tides ? this._settings.tides.channels : this._settings.channels) || [];
        const next = cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r];
        this._saveSettings(tides ? { tides: { channels: next } } : { channels: next });
      } else if (act === "tideev" && this._settings) {
        const e = a.dataset.e, cur = this._settings.tides.events || [];
        this._saveSettings({ tides: { events: cur.includes(e) ? cur.filter((x) => x !== e) : [...cur, e] } });
      } else if (act === "tidest" && this._settings) {
        const id = a.dataset.id, cur = this._settings.tides.stations || [];
        this._saveSettings({ tides: { stations: cur.some((x) => x.id === id) ? cur.filter((x) => x.id !== id) : [...cur, { id, name: a.dataset.n }] } });
      }
    });
    this.$("alerts").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.id === "login-pw") this._signIn(e.target.value);
    });
    this.$("alerts").addEventListener("change", (e) => {
      const el = e.target.closest("[data-set]");
      if (!el) return;
      const v = el.type === "checkbox" ? el.checked : Number(el.value), [k, sub] = el.dataset.set.split(".");
      this._saveSettings(sub ? { [k]: { [sub]: v } } : { [k]: v }); // "tides.enabled" -> { tides: { enabled } }
    });
    this._initMapInput();
    this._initPort();
    this._built = true;
    this._sdrInit();
    if (this.isConnected && this._ro) this._ro.observe(this.$("map"));
    this._setTab(this._tab);
  }

  _setTab(t) {
    if (!TABS.some(([k]) => k === t)) t = "map";
    this._tab = t;
    if (t !== "bridge") this._save("tab", t);
    if (t === "bridge") this._openBridge();
    else this._closeBridge();
    if (t !== "bridge") this._sdrP?.panel.mount(this.$("map"), "map"); // the Listen panel: on the map, or in the bridge
    for (const b of this.$("tabs").querySelectorAll("button")) b.classList.toggle("on", b.dataset.t === t);
    for (const [k] of TABS) this.$("p-" + k).classList.toggle("on", k === t);
    if (t === "alerts") this._loadAlerts();
    if (t === "tides") this._openTides();
    if (t === "port") this._loadPortTab(true);
    this._renderAll();
  }

  async _select(mmsi) {
    this._lm = null;
    this._sel = mmsi || null;
    this._selData = mmsi ? this._byMmsi?.get(mmsi) || null : null;
    this._bridge?.setData(this._bridgeList(), this._sel);
    this._renderAll();
    if (mmsi) {
      await this._loadSel();
      this._bridge?.setData(this._bridgeList(), this._sel);
      this._renderAll();
    }
  }

  // ---- port ------------------------------------------------------------------------------------
  // The Port tab: ais-monitor's log of port calls at the home port (arrivals, berths, time alongside, anchorage waits,
  // last / next port), its numbers by hour / day / month / year, and the regular services worked out from it.

  _initPort() {
    const get = (k, d) => {
      try {
        return localStorage.getItem("ships-card:" + k) ?? d;
      } catch (e) {
        return d;
      }
    };
    this._ptView = get("ptview", "stats");
    this._ptPeriod = get("ptperiod", "month");
    this._ptF = { op: "", grp: "", berth: "", q: "" };
    const pane = this.$("p-port");
    pane.addEventListener("click", (e) => {
      const el = e.target.closest("[data-pt]");
      if (!el) return;
      const k = el.dataset.pt, v = el.dataset.v ?? "";
      if (k === "period") {
        Object.assign(this, { _ptView: "stats", _ptPeriod: v, _ptAt: null });
        this._save("ptperiod", v);
        this._save("ptview", "stats");
      } else if (k === "sched") {
        this._ptView = "schedule";
        this._save("ptview", "schedule");
      } else if (k === "nav") this._ptAt = v === "now" ? null : Number(v);
      else if (k === "drill") {
        const per = { year: "month", month: "day", day: "hour" }[this._ptPeriod];
        if (!per) return;
        this._ptPeriod = per;
        this._save("ptperiod", per);
        this._ptAt = Number(v);
      } else if (k === "op") this._ptF.op = this._ptF.op === v ? "" : v;
      else if (k === "grp") this._ptF.grp = this._ptF.grp === v ? "" : v;
      else if (k === "berth") this._ptF.berth = this._ptF.berth === v ? "" : v;
      else if (k === "q") this._ptF.q = this._ptF.q === v ? "" : v;
      else if (k === "clear") this._ptF = { op: "", grp: "", berth: "", q: "" };
      else if (k === "ves") {
        e.stopPropagation();
        this._select(Number(v));
        return this._setTab("vessel");
      } else if (k === "months") {
        this._ptAllMonths = !this._ptAllMonths;
        return this._renderPort(true);
      } else if (k === "occ") {
        this._ptOcc = !this._ptOcc;
        return this._renderPort(true);
      } else return;
      this._loadPortTab(true);
    });
    let tq;
    pane.addEventListener("input", (e) => {
      if (e.target.id !== "pt-q") return;
      clearTimeout(tq);
      tq = setTimeout(() => {
        this._ptF.q = e.target.value.trim();
        this._loadPortTab();
      }, 350);
    });
    pane.addEventListener("change", (e) => {
      if (e.target.id === "pt-op") this._ptF.op = e.target.value;
      else if (e.target.id === "pt-berth") this._ptF.berth = e.target.value;
      else return;
      this._loadPortTab(true);
    });
  }

  async _loadPortTab(rerender) {
    if (rerender) this._renderPort(true);
    const f = this._ptF, qs = new URLSearchParams(), seq = (this._ptSeq = (this._ptSeq || 0) + 1);
    for (const k of ["op", "grp", "berth", "q"]) if (f[k]) qs.set(k, f[k]);
    try {
      if (this._ptView === "schedule") {
        const d = await this._mon("/api/port/schedule?" + qs);
        if (seq !== this._ptSeq) return;
        this._ptSched = d;
      } else {
        qs.set("period", this._ptPeriod);
        if (this._ptAt) qs.set("at", this._ptAt);
        const d = await this._mon("/api/port/stats?" + qs);
        if (seq !== this._ptSeq) return;
        this._ptData = d;
        if (!f.op && !f.q && !f.grp && !f.berth) Object.assign(this, { _ptOpList: d.operators, _ptBerthList: d.berths });
      }
      const got = this._ptView === "schedule" ? this._ptSched : this._ptData;
      this._ptErr = got?.error && !got.port ? got.error : null;
    } catch (e) {
      if (seq !== this._ptSeq) return;
      this._ptErr = /HTTP 404/.test(e.message) ? "This ais-monitor doesn't log port calls yet: update it to 1.22 or later." : `Can't reach ais-monitor (${e.message || e}).`;
    }
    this._renderPort();
  }

  _renderPort(force) {
    if (!this._built || this._tab !== "port") return;
    const ctl = this.$("ptctl"), box = this.$("pt");
    const sched = this._ptView === "schedule", d = sched ? this._ptSched : this._ptData;
    const port = d?.port ?? this._ptData?.port ?? this._ptSched?.port;
    const typing = ctl.contains(this.shadowRoot.activeElement) && /^(INPUT|SELECT)$/.test(this.shadowRoot.activeElement.tagName);
    if (force || !typing) ctl.innerHTML = this._ptControls(port, d);
    if (this._ptErr) return void (box.innerHTML = `<div class="empty">${esc(this._ptErr)}</div>`);
    if (!d) return void (box.innerHTML = `<div class="empty">Loading…</div>`);
    box.innerHTML = sched ? this._ptScheduleHtml(d) : this._ptStatsHtml(d);
    if (!sched) this._ptChart(this.$("pt-chart"), d);
  }

  _ptLabel(d) {
    const f = new Date(d.from), thisYear = f.getFullYear() === new Date().getFullYear();
    if (d.period === "hour") return `${f.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${hhmm(d.from)}–${hhmm(d.to)}`;
    if (d.period === "month") return f.toLocaleDateString([], { month: "long", year: "numeric" });
    if (d.period === "year") return String(f.getFullYear());
    return f.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) });
  }

  _ptControls(port, d) {
    const sched = this._ptView === "schedule", F = this._ptF, st = this._ptData;
    const since = st?.since ?? this._ptSched?.since, count = st?.count ?? this._ptSched?.count;
    let h = `<div class="panel aphead"><ha-icon icon="mdi:anchor" style="color:var(--primary-color);--mdc-icon-size:28px"></ha-icon>
      <div style="flex:1;min-width:200px"><div style="font-size:1.05em">${port ? `<b>${esc(port.name)}</b> <span class="muted">· ${num(port.berths.length)} berths, ${num(port.anchorages.length)} anchorages, ${num(port.radius, 1)} nm around</span>` : "No home port"}</div>
        <div class="muted" style="font-size:.8em">${port && since ? `records since ${esc(new Date(since).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }))}${count !== undefined ? ` · ${num(count)} calls logged` : ""}` : ""}</div>
        <div class="muted" style="font-size:.75em">Ships of 50 m or more that stop in the harbour (alongside or at anchor), from their own AIS reports. No free archive of past AIS positions exists, so this log builds up from the day it started.</div></div></div>`;
    if (!port) return h;
    const nav = !sched && d?.from ? `<div class="apnav"><button class="btn" data-pt="nav" data-v="${d.prev ?? ""}" ${d.prev ? "" : "disabled"} title="Earlier">‹</button><span>${esc(this._ptLabel(d))}</span>
      <button class="btn" data-pt="nav" data-v="${d.next ?? ""}" ${d.next ? "" : "disabled"} title="Later">›</button>${this._ptAt ? `<button class="btn" data-pt="nav" data-v="now">Now</button>` : ""}</div>` : "";
    h += `<div class="aprow"><div class="seg">${[["hour", "Hour"], ["day", "Day"], ["month", "Month"], ["year", "Year"]].map(([k, l]) => `<button data-pt="period" data-v="${k}" class="${!sched && this._ptPeriod === k ? "on" : ""}">${l}</button>`).join("")}
      <button data-pt="sched" class="${sched ? "on" : ""}"><ha-icon icon="mdi:calendar-clock" style="--mdc-icon-size:15px;vertical-align:-3px"></ha-icon> Schedule</button></div>${nav}</div>`;
    const ops = (this._ptOpList || []).filter((o) => o.op), berths = (this._ptBerthList || []);
    h += `<div class="apfilter"><input type="search" id="pt-q" placeholder="Filter: ship, line, port, berth, IMO, flag" value="${esc(F.q)}">
      <select id="pt-op"><option value="">All lines</option>${ops.map((o) => `<option value="${esc(o.op)}" ${F.op === o.op ? "selected" : ""}>${esc(o.name)} (${num(o.arr + o.dep)})</option>`).join("")}
        <option value="-" ${F.op === "-" ? "selected" : ""}>Other / not known</option>${F.op && F.op !== "-" && !ops.some((o) => o.op === F.op) ? `<option value="${esc(F.op)}" selected>${esc(F.op)}</option>` : ""}</select>
      <select id="pt-berth"><option value="">All berths</option>${(port.berths || []).map((b) => b.n).concat(berths.map((b) => b.name)).filter((n, i, a) => a.indexOf(n) === i)
        .map((n) => `<option value="${esc(n)}" ${F.berth === n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      ${F.op || F.q || F.grp || F.berth ? `<button class="btn" data-pt="clear"><ha-icon icon="mdi:filter-remove-outline"></ha-icon>Clear filters</button>` : ""}</div>
      <div class="chips" style="margin-top:8px"><button data-pt="grp" data-v="" class="${F.grp ? "" : "on"}">All types</button>${PT_GROUPS.map(([k, l, i, c]) =>
        `<button data-pt="grp" data-v="${k}" class="${F.grp === k ? "on" : ""}" style="--c:${c}"><ha-icon icon="${i}"></ha-icon>${l}</button>`).join("")}</div>`;
    return h;
  }

  _ptShip(c, click = true) {
    const g = PT_GROUP[c.grp] || PT_GROUP.other;
    return `<span class="${click ? "cl" : ""}" ${click ? `data-pt="q" data-v="${esc(c.name || String(c.mmsi))}"` : ""} title="${esc([c.tl || c.sub, c.len ? `${c.len} m` : "", country(c.flag)].filter(Boolean).join(" · "))}">
      <ha-icon icon="${g[2]}" style="--mdc-icon-size:16px;color:${g[3]};vertical-align:-3px"></ha-icon> <b>${esc(c.name || `MMSI ${c.mmsi}`)}</b> ${flagEmoji(c.flag)}</span>
      <ha-icon class="ptinfo" icon="mdi:information-outline" data-pt="ves" data-v="${c.mmsi}" title="Vessel details"></ha-icon>`;
  }

  _ptStatsHtml(d) {
    const T = d.totals, n = T.arr + T.dep, P = d.period, F = this._ptF;
    const slotL = (t) => (P === "hour" || P === "day" ? hhmm(t) : P === "month" ? new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : new Date(t).toLocaleDateString([], { month: "long" }));
    const unit = { hour: "5 minutes", day: "hour", month: "day", year: "month" }[P];
    const lines = d.operators.filter((o) => o.op);
    const tile = (l, v, sub = "") => `<div class="tile"><div class="l">${l}</div><div class="v">${v}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    const tiles = `<div class="tiles" style="margin-top:10px">
      ${tile(`<ha-icon class="apdir arr" icon="mdi:arrow-down-bold-circle-outline"></ha-icon> Arrivals`, num(T.arr))}
      ${tile(`<ha-icon class="apdir dep" icon="mdi:arrow-up-bold-circle-outline"></ha-icon> Departures`, num(T.dep), T.est ? `${num(T.est)} estimated` : "")}
      ${tile("In port now", num(d.inport.length), d.inport.length ? `${num(d.inport.filter((c) => c.now?.k === "b").length)} alongside · ${num(d.inport.filter((c) => c.now?.k === "a").length)} at anchor` : "")}
      ${tile("Ships", num(T.ships), lines.length ? `${num(lines.length)} known lines` : "")}
      ${tile("Busiest " + (P === "year" ? "month" : P === "month" ? "day" : P === "day" ? "hour" : "5 min"), d.busiest ? esc(slotL(d.busiest.t)) : "–", d.busiest ? `${num(d.busiest.arr + d.busiest.dep)} arrivals and departures` : "")}
      ${tile("Time alongside", T.along ? dur(T.alongMs / T.along) : "–", T.along ? `average of ${num(T.along)} calls` : "")}
      ${tile("Anchorage wait", T.waited ? dur(T.wait / T.waited) : "–", T.waited ? `average · ${num(T.waited)} waited first` : "")}</div>`;
    const chart = `<div class="panel" style="margin-top:10px"><h4 style="display:flex;flex-wrap:wrap;align-items:center">Arrivals and departures per ${unit}<span class="apkey"><span><i style="background:var(--ap-arr)"></i>Arrivals</span><span><i style="background:var(--ap-dep)"></i>Departures</span></span>
      ${P !== "hour" ? `<span class="muted" style="margin-left:auto;font-weight:400;text-transform:none;letter-spacing:0">tap a bar to zoom in</span>` : ""}</h4><div class="apchart" id="pt-chart"></div></div>`;
    const since = (t) => {
      const dd = new Date(t), today = new Date().toDateString() === dd.toDateString();
      return today ? hhmm(t) : dd.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
    };
    const inport = !this._ptAt && d.inport.length ? `<div class="panel" style="margin-top:10px"><h4>In port now</h4><div class="fchips">${d.inport.map((c) => {
      const g = PT_GROUP[c.grp] || PT_GROUP.other, w = c.now || {};
      return `<button data-pt="q" data-v="${esc(c.name || String(c.mmsi))}" title="${esc(`${c.tl || ""}${c.from ? ` · from ${portName(c.from)}` : ""}`)}"><ha-icon icon="${g[2]}" style="--c:${g[3]}"></ha-icon><b>${esc(c.name || c.mmsi)}</b>
        <span class="n">${w.moving ? "moving" : w.k === "a" ? "at anchor" : esc(shortBerth(w.n))}${c.how === "start" ? " · before the log" : ` · since ${esc(since(c.arr))}`}</span></button>`;
    }).join("")}</div></div>` : "";
    if (!n && !d.list.length) {
      const any = F.op || F.q || F.grp || F.berth;
      return tiles + chart + inport + `<div class="empty">${any ? "Nothing matches these filters in this period." : d.count ? "No port calls logged in this period." : "Nothing logged yet. A call is logged as ships arrive and stop (the ones in port now are above), and its departure when it leaves the harbour."}</div>`;
    }
    const tbl = (head, rows) => `<div class="apscroll"><table><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="9" class="muted">None</td></tr>`}</tbody></table></div>`;
    const max = Math.max(1, ...d.operators.map((a) => a.arr + a.dep));
    const opsT = `<div class="panel"><h4>Lines, busiest first</h4>${tbl(`<th>Line / operator</th><th class="r">Arr</th><th class="r">Dep</th><th class="r">Total</th><th></th>`,
      d.operators.map((o) => `<tr class="cl ${F.op === (o.op || "-") ? "on" : ""}" data-pt="op" data-v="${esc(o.op || "-")}"><td>${o.op ? esc(o.name) : `<span class="muted">${esc(o.name)}</span>`}</td>
        <td class="r">${num(o.arr)}</td><td class="r">${num(o.dep)}</td><td class="r"><b>${num(o.arr + o.dep)}</b></td><td style="width:70px"><span class="apshare" style="width:${Math.max(2, ((o.arr + o.dep) / max) * 64).toFixed(0)}px"></span></td></tr>`).join(""))}</div>`;
    const shipsT = `<div class="panel"><h4>Ships, most calls first</h4>${tbl(`<th>Ship</th><th>Line</th><th>Berth</th><th class="r">Arr</th><th class="r">Dep</th>`,
      d.ships.map((s) => `<tr class="${F.q === s.name ? "on" : ""}"><td>${this._ptShip(s)}</td><td>${esc(s.op || "")}</td><td>${esc((s.berths || []).map(shortBerth).join(", "))}</td>
        <td class="r">${num(s.arr)}</td><td class="r">${num(s.dep)}</td></tr>`).join(""))}</div>`;
    const berthsT = `<div class="panel"><h4>Berths and anchorages, busiest first</h4>${tbl(`<th>Where</th><th class="r">Stays</th><th class="r">Ships</th><th class="r">Average stay</th>`,
      d.berths.map((b) => `<tr class="cl ${F.berth === b.name ? "on" : ""}" data-pt="berth" data-v="${esc(b.name)}"><td><ha-icon icon="${b.k === "b" ? "mdi:pier-crane" : b.k === "a" ? "mdi:anchor" : "mdi:map-marker-outline"}" style="--mdc-icon-size:16px;vertical-align:-3px;color:var(--secondary-text-color)"></ha-icon> ${esc(b.name)}</td>
        <td class="r">${num(b.calls)}</td><td class="r">${num(b.ships)}</td><td class="r">${dur(b.avg)}</td></tr>`).join(""))}</div>`;
    const portsT = `<div class="panel"><h4>Ports, busiest first</h4>${tbl(`<th>Port</th><th class="r">From</th><th class="r">To</th><th class="r">Total</th>`,
      d.ports.map((o) => `<tr class="cl ${F.q === (o.code || o.name) ? "on" : ""}" data-pt="q" data-v="${esc(o.code || o.name)}"><td>${o.code ? `<b>${esc(o.code)}</b> ` : ""}${esc(o.name || "")} ${flagEmoji(o.cc)}</td>
        <td class="r">${num(o.arr)}</td><td class="r">${num(o.dep)}</td><td class="r"><b>${num(o.arr + o.dep)}</b></td></tr>`).join("") || `<tr><td colspan="4" class="muted">From the ships' AIS destinations: none recognised yet</td></tr>`)}</div>`;
    const HOW = { start: "Already in port when the log started: its arrival time isn't known", gap: "Around a gap in AIS coverage: estimated from the reports before and after it", pass: "In the harbour for hours, but never seen stopped (gaps in AIS coverage)", lost: "Not heard from again: departure is when it was last seen in port" };
    const when = (t) => (t ? (P === "hour" || P === "day" ? hhmm(t) : new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) : "");
    const list = `<div class="panel" style="margin-top:10px"><h4>Port calls${d.list.length >= 500 ? " (latest 500)" : ""}</h4>${tbl(`<th>Arrived</th><th>Departed</th><th>Ship</th><th>Line</th><th>Berth</th><th class="r">Alongside</th><th class="r">Wait</th><th>From</th><th>Next port</th>`,
      d.list.map((c) => {
        const est = c.how !== "seen" ? ` class="est" title="${esc(HOW[c.how] || "")}"` : "";
        const stay = c.dep ? c.alongMs : c.along ? Date.now() - c.along : 0;
        return `<tr><td${est}>${c.how === "start" ? "before the log" : (c.how !== "seen" ? "≈" : "") + esc(when(c.arr))}</td><td${c.dep ? est : ""}>${c.dep ? (c.how !== "seen" ? "≈" : "") + esc(when(c.dep)) : `<span class="ptnow">in port</span>`}</td>
          <td>${this._ptShip(c)}</td><td>${esc(c.op || "")}</td>
          <td class="cl" data-pt="berth" data-v="${esc(c.berth)}" title="${esc(c.stops.map((s) => `${s.n}: ${when(s.f)}–${s.t ? when(s.t) : "now"}`).join("\n"))}">${esc(shortBerth(c.berth))}${c.stops.length > 1 ? ` <span class="muted">+${c.stops.length - 1}</span>` : ""}</td>
          <td class="r">${stay ? dur(stay) : ""}</td><td class="r">${c.wait ? dur(c.wait) : ""}</td>
          <td>${c.from ? esc(portName(c.from)) : `<span class="muted">–</span>`}</td><td>${c.to ? esc(portName(c.to)) : c.dep ? `<span class="muted">–</span>` : ""}</td></tr>`;
      }).join(""))}
      <div class="muted" style="font-size:.75em;margin-top:6px">Arrived: first stopped in the harbour (at anchor or alongside); departed: left its last berth. Times from the ship's own AIS reports; ≈ through a gap in coverage. Wait: at anchor before going alongside. From / next port: the AIS destinations it set before and after. Tap a ship, line, berth or port to filter by it; hover a berth for every stop.</div></div>`;
    const groups = d.groups.length > 1 ? `<div class="panel"><h4>Types</h4>${tbl(`<th>Type</th><th class="r">Arr</th><th class="r">Dep</th>`,
      d.groups.map((g) => {
        const G = PT_GROUP[g.grp] || PT_GROUP.other;
        return `<tr class="cl ${F.grp === g.grp ? "on" : ""}" data-pt="grp" data-v="${esc(g.grp)}"><td><ha-icon icon="${G[2]}" style="--mdc-icon-size:16px;vertical-align:-3px;color:${G[3]}"></ha-icon> ${G[1]}</td><td class="r">${num(g.arr)}</td><td class="r">${num(g.dep)}</td></tr>`;
      }).join(""))}</div>` : "";
    return tiles + chart + inport + `<div class="grid2">${opsT}${shipsT}</div><div class="grid2">${berthsT}${portsT}${groups}</div>` + list;
  }

  _ptChart(el, d) {
    if (!el) return;
    const items = d.slots, P = d.period;
    const W = Math.max(280, el.clientWidth || 600), H = 150, pad = { l: 30, r: 4, t: 8, b: 18 };
    const max = Math.max(1, ...items.map((x) => x.arr + x.dep));
    const bw = (W - pad.l - pad.r) / items.length, y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
    const lab = (t) => (P === "hour" ? hhmm(t) : P === "day" ? new Date(t).toLocaleTimeString([], { hour: "numeric" }) : P === "month" ? String(new Date(t).getDate()) : new Date(t).toLocaleDateString([], { month: "short" }));
    const drill = P !== "hour";
    let g = "";
    for (const v of [0, max]) g += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${pad.l - 4}" y="${y(v) + 3}" text-anchor="end">${num(v)}</text>`;
    items.forEach((s, i) => {
      const x = pad.l + i * bw + 1, w = Math.max(1, bw - 2), ya = y(s.arr), yt = y(s.arr + s.dep);
      const tip = `<title>${esc(lab(s.t))}: ${num(s.arr)} arrivals, ${num(s.dep)} departures</title>`;
      const da = drill ? ` data-pt="drill" data-v="${s.t}"` : "";
      if (s.arr) g += `<rect x="${x.toFixed(1)}" y="${ya.toFixed(1)}" width="${w.toFixed(1)}" height="${(y(0) - ya).toFixed(1)}" fill="var(--ap-arr)"${da}>${tip}</rect>`;
      if (s.dep) g += `<rect x="${x.toFixed(1)}" y="${yt.toFixed(1)}" width="${w.toFixed(1)}" height="${(ya - yt).toFixed(1)}" fill="var(--ap-dep)"${da}>${tip}</rect>`;
      if (drill && !s.arr && !s.dep) g += `<rect x="${x.toFixed(1)}" y="${pad.t}" width="${w.toFixed(1)}" height="${H - pad.t - pad.b}" fill="transparent"${da}>${tip}</rect>`;
      const every = Math.ceil(items.length / 12);
      if (i % every === 0) g += `<text class="ax" x="${(x + w / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(lab(s.t))}</text>`;
    });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg>`;
  }

  // The schedule: ships heading here (AIS destination and ETA), the liner services (a line's calls on the same weekday,
  // whatever the ship), the ships that keep coming back, and the cruise season beside CruiseMapper's published one.
  _ptScheduleHtml(d) {
    const tm = (m) => hhmm(new Date(2000, 0, 1, Math.floor(m / 60), m % 60).getTime());
    const dayName = (i, f = "long") => new Date(2023, 0, 1 + i).toLocaleDateString([], { weekday: f });
    const DAY = [[1, "M"], [2, "T"], [3, "W"], [4, "T"], [5, "F"], [6, "S"], [0, "S"]];
    const dayFmt = (t) => {
      const dd = new Date(t), today = new Date(), tom = new Date(Date.now() + 86400000);
      return dd.toDateString() === today.toDateString() ? `today ${hhmm(t)}` : dd.toDateString() === tom.toDateString() ? `tomorrow ${hhmm(t)}` : dd.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    };
    const tbl = (head, rows, empty) => `<div class="apscroll"><table><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="12" class="muted">${empty || "None"}</td></tr>`}</tbody></table></div>`;
    const head = `<div class="panel" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><ha-icon icon="mdi:calendar-clock" style="color:var(--primary-color)"></ha-icon>
      <div style="flex:1;min-width:240px;font-size:.85em">Worked out from the last ${Math.round(d.days / 7)} weeks of the log. Container lines run weekly loops with a different ship each week, so a <b>service</b> is a line's calls on the same weekday; ferries, ro-ro and coastal ships are matched <b>by ship</b>. ${d.count < 20 ? "The picture fills in over a few weeks." : ""}</div>
      <button class="btn ${this._ptOcc ? "on" : ""}" data-pt="occ"><ha-icon icon="mdi:${this._ptOcc ? "eye" : "eye-off"}-outline"></ha-icon>${this._ptOcc ? "Hide" : "Show"} occasional</button></div>`;
    // Heading here.
    const now = Date.now();
    const exp = `<div class="panel"><h4>Heading here <span class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">· ships whose AIS destination is ${esc(d.port.name)}, by their ETA</span></h4>${tbl(`<th>ETA (AIS)</th><th>At its speed</th><th>Ship</th><th>Line</th><th>From</th><th class="r">Distance</th><th class="r">Speed</th>`,
      d.expected.map((c) => `<tr><td${c.eta && c.eta < now ? ` class="est" title="ETA passed"` : ""}>${c.eta ? esc(dayFmt(c.eta)) : `<span class="muted">none</span>`}</td><td class="est">${c.byDist ? esc(dayFmt(c.byDist)) : ""}</td>
        <td>${this._ptShip(c, false)}</td><td>${esc(c.op || "")}</td><td>${c.from ? esc(portName(c.from)) : ""}</td><td class="r">${c.nm != null ? `${num(c.nm)} nm` : ""}</td><td class="r">${c.sog != null ? `${num(c.sog, 1)} kn` : ""}</td></tr>`).join(""),
      "No ship has set its destination here right now")}
      <div class="muted" style="font-size:.75em;margin-top:6px">ETAs are typed in by each ship's crew (in UTC, shown here in local time); "at its speed" is the distance at its current speed, as the crow flies.</div></div>`;
    // Liner services.
    const svcs = d.services.filter((s) => this._ptOcc || s.regular);
    const svcT = `<div class="panel"><h4>Liner services <span class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">· regular once seen 3 weeks or more on the same weekday</span></h4>${tbl(`<th>Line</th><th>Day</th><th>Usual arrival</th><th class="r">Stay</th><th>Berth</th><th>From → next</th><th class="r">Weeks</th><th>Ships</th><th>Next expected</th>`,
      svcs.map((s) => `<tr class="cl" data-pt="op" data-v="${esc(s.op || "-")}" title="First ${esc(new Date(s.first).toLocaleDateString())}, last ${esc(new Date(s.last).toLocaleDateString())}">
        <td><b>${esc(s.op || "Line not known")}</b>${s.regular ? "" : ` <span class="muted">(occasional)</span>`}</td><td>${esc(dayName(s.wd))}</td><td><b>${esc(tm(s.time))}</b> <span class="muted">±${dur(s.spread * 60000)}</span></td>
        <td class="r">${s.stay ? dur(s.stay) : ""}</td><td>${esc(shortBerth(s.berth))}</td><td>${esc([s.from && portName(s.from), s.to && portName(s.to)].filter(Boolean).join(" → "))}</td>
        <td class="r" title="${num(s.weeks)} of ${num(s.expected)} weeks">${num(s.weeks)}${s.expected ? ` <span class="muted">${Math.round(s.rate * 100)}%</span>` : ""}</td>
        <td style="white-space:normal;min-width:180px">${s.ships.map((x) => esc(x.name)).join(", ")}</td><td>${s.next ? esc(dayFmt(s.next)) : ""}</td></tr>`).join(""),
      d.services.length ? "None regular yet (show occasional ones above)" : "Not enough history yet: services show up after a line has called on the same weekday two weeks running")}</div>`;
    // By ship.
    const sh = d.ships.filter((s) => this._ptOcc || s.regular);
    const every = (ms) => (ms >= 1.5 * 86400000 ? `${num(ms / 86400000, ms < 10 * 86400000 ? 1 : 0)} days` : dur(ms));
    const shipT = `<div class="panel"><h4>Ships that keep coming back <span class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">· regular once seen 3 times at much the same interval</span></h4>${tbl(`<th>Ship</th><th>Line</th><th class="r">Calls</th><th>Every</th><th>Days</th><th>Usual arrival</th><th>Berth</th><th>From → next</th><th>Next expected</th>`,
      sh.map((s) => `<tr title="First ${esc(new Date(s.first).toLocaleDateString())}, last ${esc(new Date(s.last).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}">
        <td>${this._ptShip(s)}${s.regular ? "" : ` <span class="muted">(occasional)</span>`}</td><td>${esc(s.op || "")}</td><td class="r">${num(s.calls)}</td><td>${s.every ? `${every(s.every)} <span class="muted">±${every(s.dev)}</span>` : ""}</td>
        <td><span class="apdays">${DAY.map(([i, l]) => `<b class="${s.days[i] ? "on" : ""}" title="${dayName(i)}: ${s.days[i]}×">${l}</b>`).join("")}</span></td>
        <td>${esc(tm(s.time))} <span class="muted">±${dur(s.spread * 60000)}</span></td><td>${esc(shortBerth(s.berth))}</td>
        <td>${esc([s.from && portName(s.from), s.to && portName(s.to)].filter(Boolean).join(" → "))}</td><td>${s.inport ? `<span class="ptnow">in port</span>` : s.next ? esc(dayFmt(s.next)) : ""}</td></tr>`).join(""),
      d.ships.length ? "None regular yet (show occasional ones above)" : "No ship has called twice yet")}</div>`;
    return head + exp + svcT + shipT + this._ptCruiseHtml(d.cruise);
  }

  // The cruise season as a calendar: each scheduled call (CruiseMapper) ticked when AIS saw it; AIS calls the published
  // schedule doesn't have in orange.
  _ptCruiseHtml(cr) {
    if (!cr) return "";
    const months = [...new Set([...cr.months, ...cr.calls.map((c) => { const d = new Date(c.day); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })])].sort();
    const now = Date.now(), sched = cr.calls.filter((c) => !c.unscheduled), logFrom = cr.logFrom || 0;
    const pre = (c) => !c.ais && !c.unscheduled && (c.arr || c.day + 86400000) < logFrom; // before the log started
    const past = sched.filter((c) => (c.dep || c.day + 86400000) < now && !pre(c));
    const seenPast = past.filter((c) => c.ais).length, extra = cr.calls.filter((c) => c.unscheduled).length;
    const src = cr.source ? `<a href="${esc(cr.source)}" target="_blank" rel="noreferrer">CruiseMapper</a>` : "";
    let h = `<div class="panel"><h4>Cruise calls <span class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">· ${num(sched.length)} calls scheduled${src ? ` (${src})` : ""}${past.length ? `, AIS saw ${num(seenPast)} of the ${num(past.length)} since the log started` : ""}${extra ? `, plus ${num(extra)} not on the schedule` : ""}</span></h4>
      <div class="ptkey"><span><i class="ok"></i>Scheduled, seen by AIS</span><span><i class="miss"></i>Scheduled, not seen (yet)</span><span><i class="pre"></i>Before the log started</span><span><i class="xtra"></i>Seen, not on the schedule</span></div>`;
    if (!months.length) return h + `<div class="muted" style="font-size:.85em;padding:8px 0">${cr.source ? "No cruise calls this year yet." : "No published cruise schedule for this port (set HOME_PORT_CRUISEMAPPER), and no cruise calls logged yet."}</div></div>`;
    const showMonths = this._ptAllMonths ? months : months.filter((m) => m >= `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`).slice(0, 3);
    for (const m of showMonths.length ? showMonths : months.slice(-2)) {
      const [Y, M] = m.split("-").map(Number), first = new Date(Y, M - 1, 1), n = new Date(Y, M, 0).getDate(), lead = (first.getDay() + 6) % 7;
      let cells = Array.from({ length: lead }, () => `<div class="ptday off"></div>`).join("");
      for (let day = 1; day <= n; day++) {
        const t = new Date(Y, M - 1, day).getTime(), list = cr.calls.filter((c) => c.day === t);
        const today = new Date().toDateString() === new Date(t).toDateString();
        cells += `<div class="ptday ${today ? "today" : ""}"><div class="dn">${day}</div>${list.map((c) => {
          const cls = c.unscheduled ? "xtra" : c.ais ? "ok" : pre(c) ? "pre" : "miss";
          const tip = [c.ship, c.line, c.arr ? `scheduled ${hhmm(c.arr)}–${c.dep ? hhmm(c.dep) : "?"}` : "", c.ais ? `AIS: ${hhmm(c.ais.arr)}–${c.ais.dep ? hhmm(c.ais.dep) : "in port"}, ${c.ais.berth}` : c.unscheduled ? "" : "not seen by AIS"].filter(Boolean).join("\n");
          return `<div class="ptc ${cls}" title="${esc(tip)}" ${c.ais ? `data-pt="ves" data-v="${c.ais.mmsi}"` : ""}>${esc(c.ship)}</div>`;
        }).join("")}</div>`;
      }
      h += `<div class="ptmonth"><div class="mh">${esc(first.toLocaleDateString([], { month: "long", year: "numeric" }))}</div><div class="ptcal">${["M", "T", "W", "T", "F", "S", "S"].map((x) => `<div class="wd">${x}</div>`).join("")}${cells}</div></div>`;
    }
    if (months.length > showMonths.length) h += `<button class="btn" style="margin-top:8px" data-pt="months">${this._ptAllMonths ? "Coming months only" : `All ${months.length} months`}</button>`;
    return h + `<div class="muted" style="font-size:.75em;margin-top:6px">Scheduled times are the published ones (port local time); tap a seen call for the ship. CruiseMapper keeps only part of past months, so the comparison builds up as the season goes.</div></div>`;
  }

  // ---- tides --------------------------------------------------------------------------------
  // The Tides tab: the Tides card (tides-card.js, loaded on first use, like the bridge view), fed by this monitor's
  // /api/tides relay; by default the nearest Canadian Hydrographic Service station to each location.
  async _openTides() {
    if (this._tidesEl || this._tidesLoading) return;
    this._tidesLoading = true;
    try {
      const here = new URL(import.meta.url);
      await import(new URL("./tides-card.js" + here.search, here).href);
      const el = document.createElement("tides-card");
      el.authToken = () => this._monToken || "";
      el.setConfig({ monitor: this._config.monitor, auto_stations: true, embedded: true });
      this.$("tides").innerHTML = "";
      this.$("tides").appendChild(el);
      this._tidesEl = el;
      // The location's name is known before the monitor's location list has loaded (which _center() needs).
      el.showPlace(this._center() || (this._loc && !this._loc.startsWith("pt:") ? { name: this._loc } : null));
    } catch (e) {
      this.$("tides").innerHTML = `<div class="muted" style="padding:30px;text-align:center">Couldn't load the tides: ${esc(e.message || e)}</div>`;
    } finally {
      this._tidesLoading = false;
    }
  }

  // ---- bridge view ---------------------------------------------------------------------------

  // Every vessel we know about, with the selected one's fuller record.
  _bridgeList() {
    const m = new Map(this._byMmsi || []);
    if (this._sel && this._selData?.lat !== undefined) m.set(this._sel, { ...(m.get(this._sel) || {}), ...this._selData });
    return [...m.values()];
  }

  async _openBridge() {
    if (this._bridge || this._bridgeLoading) return;
    // Nothing selected: the nearest vessel under way (else the nearest).
    if (!this._sel || !this._byMmsi?.has(this._sel)) {
      const vs = (this._vessels || []).filter((v) => v.lat !== undefined).sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9));
      const pick = vs.find((v) => v.sog > 0.5 && (v.posAge ?? 0) < 180) || vs[0];
      if (pick) this._select(pick.mmsi);
    }
    this._bridgeLoading = true;
    try {
      const here = new URL(import.meta.url);
      const [mod, token] = await Promise.all([import(new URL("./ships-bridge.js" + here.search, here).href), this._cesiumToken(), this._sdrInit()]);
      if (this._tab !== "bridge" || !this.isConnected) return;
      this._bridge = new mod.Bridge(this.$("bridge"), {
        token,
        saveToken: async (t) => {
          await this._saveCesiumToken(t);
          this._closeBridge();
          this._openBridge();
        },
        color: (v) => CLASS[v.cls]?.c || "#9e9e9e",
        onPick: (mmsi) => this._select(mmsi),
        onExit: () => this._setTab("map"),
        label: (v) => ({
          nm: `${flagEmoji(v.flag)} ${v.name || v.mmsi}`.trim(),
          sub: [v.cls === "mil" && v.navy ? v.navy : v.sub || v.typeLabel, v.length ? `${v.length} m` : "", v.dest ? `→ ${v.dest}` : ""].filter(Boolean).join(" · "),
        }),
        status: (v) => STATUS[v.status] || "",
        photo: (mmsi) => this.photo(mmsi),
        models: this._config.ship_models !== false,
        sdr: this._sdrP,
      });
      this._bridge.setData(this._bridgeList(), this._sel);
      this._bridge.start();
    } catch (e) {
      this.$("bridge").innerHTML = `<div class="muted" style="padding:30px;text-align:center">Couldn't load the bridge view: ${esc(e.message || e)}</div>`;
    } finally {
      this._bridgeLoading = false;
    }
  }

  _closeBridge() {
    if (!this._bridge) return;
    this._bridge.destroy();
    this._bridge = null;
  }

  // Listen (the `sdr` option): one Pi-SDR listener and its panel per card (sdr-listen.js, loaded only when set up),
  // shown on the map and moved into the bridge while that's open, so listening carries on across the tabs.
  _sdrInit() {
    if (!this._config.sdr?.url) return null;
    return (this._sdrReady ??= (async () => {
      const here = new URL(import.meta.url);
      const { SdrListener, SdrPanel } = await import(new URL("./sdr-listen.js" + here.search, here).href);
      const listener = new SdrListener(this._config.sdr, "nfm", "ships-card");
      this._sdrP = { listener, panel: new SdrPanel(listener) };
      if (this._tab !== "bridge") this._sdrP.panel.mount(this.$("map"), "map");
      return this._sdrP;
    })().catch((e) => console.warn("ships-card: Listen panel", e)));
  }

  // Cesium token: the card config's cesium_token, else the one pasted into the Bridge tab (or the Planes card's
  // Cockpit tab), kept in the HA user's profile (frontend user data), else in this browser.
  async _cesiumToken() {
    return this._config.cesium_token || (await this._pref("cesium_token", ["ships-card", "skyaware-card"]));
  }

  async _saveCesiumToken(t) {
    await this._setPref("cesium_token", t);
  }

  // A per-user setting (the Cesium token, the monitor's admin token): in the HA user's profile (frontend user data),
  // else (no HA, e.g. the standalone dashboard) in this browser.
  async _pref(k, keys = ["ships-card"]) {
    for (const key of keys) {
      try {
        const r = await this._hass?.callWS({ type: "frontend/get_user_data", key });
        if (r?.value?.[k]) return r.value[k];
      } catch (e) {}
    }
    try {
      for (const key of keys) if (localStorage.getItem(key + ":" + k)) return localStorage.getItem(key + ":" + k);
    } catch (e) {}
    return "";
  }

  async _setPref(k, v) {
    try {
      const r = await this._hass.callWS({ type: "frontend/get_user_data", key: "ships-card" });
      await this._hass.callWS({ type: "frontend/set_user_data", key: "ships-card", value: { ...(r?.value || {}), [k]: v } });
    } catch (e) {
      try {
        if (v) localStorage.setItem("ships-card:" + k, v);
        else localStorage.removeItem("ships-card:" + k);
      } catch (e2) {}
    }
  }

  // Sign in to (or out of) the monitor: the password buys an admin token, kept like the Cesium token.
  async _signIn(password) {
    const err = this.$("login-err");
    try {
      const r = await fetch((this._base || this._config.monitor[0]).replace(/\/$/, "") + "/api/login", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.token) throw new Error(d.error || `HTTP ${r.status}`);
      this._monToken = d.token;
      await this._setPref("monitor_token", d.token);
      await this._loadStatus();
      await this._loadAlerts();
    } catch (e) {
      if (err) err.textContent = e.message || String(e);
    }
  }

  async _signOut() {
    this._monToken = "";
    this._locOpen = false;
    await this._setPref("monitor_token", "");
    await this._loadStatus();
    await this._loadAlerts();
    this._renderLocPanel();
  }

  _locate(mmsi, obj) {
    const v = obj || this._byMmsi?.get(mmsi);
    if (!v || v.lat === undefined) return;
    if (obj && !this._byMmsi?.has(mmsi)) this._byMmsi?.set(mmsi, obj);
    this._select(mmsi);
    const z = this._view?.z || this._defaultView()?.z || 12;
    this._view = { x: mx(v.lon), y: my(v.lat), z: Math.max(z, 13) };
    this._flash = { mmsi, until: Date.now() + 3500 };
    setTimeout(() => this._renderMap(), 3600);
    this._setTab("map");
  }

  _renderAll() {
    if (!this._built) return;
    this._renderHead();
    if (this._tab === "map") this._renderMap();
    if (this._tab === "list") this._renderList();
    if (this._tab === "vessel") this._renderVessel();
    if (this._tab === "alerts") this._renderAlerts();
  }

  // ---- locations ---------------------------------------------------------------------------

  _renderLocPanel() {
    const box = this.$("locpanel");
    box.classList.toggle("on", !!this._locOpen);
    if (!this._locOpen) return;
    const locs = this._status?.locations || [];
    box.innerHTML = `
      <div class="lph"><b>Locations</b><span class="muted">places the list can be measured from; the first is the default</span><ha-icon icon="mdi:close" data-l="close"></ha-icon></div>
      <div class="lplist">${locs.map((l, i) => `<div class="lprow"><ha-icon icon="${i ? "mdi:map-marker-outline" : "mdi:star"}" style="color:var(--primary-color)"></ha-icon>
          <span class="grow">${esc(l.name)} <span class="muted">${l.lat.toFixed(3)}, ${l.lon.toFixed(3)}</span></span>
          ${i ? `<button class="btn" data-l="default" data-n="${esc(l.name)}" title="Make default"><ha-icon icon="mdi:star-outline"></ha-icon></button>` : ""}
          <button class="btn" data-l="remove" data-n="${esc(l.name)}" title="Remove"><ha-icon icon="mdi:close"></ha-icon></button></div>`).join("")}</div>
      <div class="lpadd">
        <div class="dd-wrap grow"><input class="q" id="pq" placeholder="Search for a place to add (port, harbour, city…)" autocomplete="off" style="width:100%"><div class="dd" id="pres"></div></div>
        <span class="muted">or</span>
        <input class="q" id="pn" placeholder="Name" style="width:140px"><button class="btn" data-l="centre"><ha-icon icon="mdi:crosshairs-gps"></ha-icon>Add the map centre</button>
      </div>
      <div class="muted" style="font-size:.75em;margin-top:6px">${this._locErr ? `<span class="bad">${esc(this._locErr)}</span> · ` : ""}Place search by OpenStreetMap (Photon, or Nominatim). Locations are saved in ais-monitor, so every device sees them.</div>`;
  }

  async _placeSearch(q) {
    const box = this.$("pres");
    if (!box) return;
    if (q.length < 3) return (box.innerHTML = "");
    try {
      // Through ais-monitor (Photon, else Nominatim when Photon is down); straight to Photon for an older monitor.
      let r;
      try {
        r = await this._mon(`/api/places?q=${encodeURIComponent(q)}`);
      } catch (e) {
        if (!/HTTP 404/.test(e.message)) throw e;
        const d = await getJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8`, {}, 8000);
        r = (d.features || []).map((f) => {
          const p = f.properties || {};
          return { name: p.name || q, where: [p.city, p.state, p.country].filter((x) => x && x !== p.name).join(", "), kind: p.osm_value || "", lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
        });
      }
      if (!Array.isArray(r)) throw new Error(r?.error || "no results");
      if (this.$("pq")?.value.trim() !== q) return; // typed on since
      this._pRes = r;
      box.innerHTML = this._pRes.map((r, i) => `<button data-l="place" data-i="${i}"><b>${esc(r.name)}</b> <span class="muted">${esc([r.where, r.kind.replace(/_/g, " ")].filter(Boolean).join(" · "))}</span></button>`).join("") || `<div class="muted" style="padding:8px">Nothing found</div>`;
    } catch (e) {
      box.innerHTML = `<div class="muted" style="padding:8px">Place search unavailable</div>`;
    }
  }

  async _locEdit(body, select) {
    try {
      const r = await this._mon("/api/locations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.error) throw new Error(r.error);
      this._locErr = null;
      if (this._status) this._status.locations = r;
      if (select) {
        this._loc = select;
        this._save("loc", select);
        this._view = null;
      }
      await this._loadStatus();
      this._poll();
    } catch (e) {
      this._locErr = e.message || String(e);
    }
    this._renderLocPanel();
    this._renderHead();
  }

  _locClick(e) {
    const b = e.target.closest("[data-l]");
    if (!b) return;
    const act = b.dataset.l;
    if (act === "close") {
      this._locOpen = false;
      this._renderLocPanel();
    } else if (act === "remove") this._locEdit({ op: "remove", name: b.dataset.n });
    else if (act === "default") this._locEdit({ op: "default", name: b.dataset.n });
    else if (act === "place") {
      const r = this._pRes[Number(b.dataset.i)];
      this._locEdit({ op: "add", name: r.name, lat: r.lat, lon: r.lon }, r.name);
    } else if (act === "centre") {
      const v = this._view || this._defaultView(), name = this.$("pn").value.trim();
      if (!name) return this.$("pn").focus();
      if (v) this._locEdit({ op: "add", name, lat: uny(v.y), lon: unx(v.x) }, name);
    }
  }

  // ---- alerts --------------------------------------------------------------------------------

  async _loadAlerts() {
    if (this._auth && !this._auth.admin) return this._renderAlerts(true);
    try {
      [this._settings, this._alerts] = await Promise.all([this._mon("/api/settings"), this._mon("/api/alerts")]);
      this._aErr = null;
    } catch (e) {
      this._aErr = e.message || String(e);
    }
    this._renderAlerts(true);
  }

  async _saveSettings(patch) {
    try {
      this._settings = await this._mon("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      this._aErr = null;
    } catch (e) {
      this._aErr = e.message || String(e);
    }
    this._renderAlerts(true);
  }

  _renderAlerts(force) {
    if (!this._built || this._tab !== "alerts") return;
    const box = this.$("alerts");
    if (!force && box.contains(this.shadowRoot.activeElement)) return;
    const s = this._settings;
    if (this._auth && !this._auth.admin) {
      box.innerHTML = `<div class="panel" style="max-width:420px;margin:20px auto">
        <h4><ha-icon icon="mdi:account-lock-outline" style="color:var(--primary-color)"></ha-icon> Viewing as a guest</h4>
        <div class="muted" style="font-size:.88em;margin-bottom:10px">Everything else here is yours to explore. Alerts and saved locations belong to whoever runs this monitor: sign in to change them.</div>
        <div class="arow" style="border:none"><input type="password" class="q" id="login-pw" placeholder="Password" autocomplete="current-password" style="flex:1">
          <button class="btn pri" data-act="login"><ha-icon icon="mdi:login"></ha-icon>Sign in</button></div>
        <div class="bad" id="login-err" style="font-size:.85em"></div></div>`;
      return;
    }
    if (!s) {
      box.innerHTML = `<div class="empty">${this._aErr ? `Can't reach ais-monitor (${esc(this._aErr)})` : "Loading…"}</div>`;
      return;
    }
    const locs = this._status?.locations || [];
    const sw = (k, on, l, sub) => `<label class="arow"><input type="checkbox" class="tg" data-set="${k}" ${on ? "checked" : ""}><div class="grow">${l}<div class="sub">${sub}</div></div></label>`;
    const icon = { warship: "mdi:shield-star", cruise: "mdi:ferry", coastguard: "mdi:lifebuoy", watched: "mdi:star", tide: "mdi:waves", test: "mdi:bell-check" };
    // Delivery chips for one kind of alert; routes not set up in the monitor's .env are greyed out.
    const routes = (g, cur = []) => `<div class="arow"><div class="grow">Send by<div class="sub">greyed out: not set up in ais-monitor's .env</div></div>
      <div class="chips">${[["webhook", "Home Assistant", "mdi:home-assistant"], ["ntfy", "ntfy", "mdi:bell-ring-outline"], ["gmail", "Email", "mdi:email-outline"]].map(([r, l, i]) =>
        `<button data-act="route" data-g="${g}" data-r="${r}" class="${s[r] && cur.includes(r) ? "on" : ""}"${s[r] ? "" : " disabled"}><ha-icon icon="${i}"></ha-icon>${l}</button>`).join("")}</div></div>`;
    const t = s.tides || { stations: [], events: [], channels: [] };
    const tideSt = [...(s.tideChoices || []), ...t.stations.filter((x) => !(s.tideChoices || []).some((c) => c.id === x.id))];
    box.innerHTML = `
      <div class="panel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:0">
        <ha-icon icon="mdi:cellphone-message" style="color:var(--primary-color)"></ha-icon>
        <div style="flex:1;min-width:220px;font-size:.88em">Sticky phone notifications when a ship <b>enters a harbour</b>: it crosses into the circle around the harbour location after being seen outside it, so ships already in port never alert. Optional <b>tide alerts</b> before high and low tide. Sent by ais-monitor through Home Assistant, ntfy and/or email; tap one to open this card.
          <div class="muted">${s.webhook || s.ntfy || s.gmail ? `<span class="good">${[s.webhook && "HA webhook set", s.ntfy && "ntfy set", s.gmail && "email set"].filter(Boolean).join(" · ")}</span>` : `<span class="bad">No HA_WEBHOOK, NTFY_URL or GMAIL_USER in ais-monitor's .env: alerts are only logged</span>`}${this._aErr ? ` · <span class="bad">${esc(this._aErr)}</span>` : ""}</div></div>
        <button class="btn" data-act="test"><ha-icon icon="mdi:send"></ha-icon>Send a test</button>
        ${this._auth?.required ? `<button class="btn" data-act="logout" title="Signed in as the owner"><ha-icon icon="mdi:logout"></ha-icon>Sign out</button>` : ""}
      </div>
      <div class="agrid">
        <div class="panel"><h4>Alert me about</h4>
          ${sw("warships", s.warships, "Warships", "military vessels, e.g. HMCS / USS / HMS in the name, or AIS type 35")}
          ${sw("cruise", s.cruise, "Cruise ships", "passenger vessels 200 m or longer")}
          ${sw("coastguard", s.coastguard, "Coast Guard ships", "CCGS / USCGC")}
          ${sw("departures", s.departures, "…and when they leave", "the same ships leaving the departure circle after at least 30 minutes inside it; it replaces the arrival notification")}
          <div class="arow"><div class="grow">Harbour circle<div class="sub">radius around each harbour location below: arrivals alert on the way in</div></div><input type="number" data-set="radius" value="${esc(s.radius)}" min="0.5" max="50" step="0.5"> nm</div>
          ${s.departures ? `<div class="arow"><div class="grow">Departure circle<div class="sub">leaving alerts when a ship goes out of this one; smaller than the harbour circle = earlier, as it pulls away (a bit more than the distance to the berth). Blank or 0: the harbour circle</div></div><input type="number" data-set="departRadius" value="${s.departRadius ? esc(s.departRadius) : ""}" placeholder="${esc(s.radius)}" min="0" max="50" step="0.25"> nm</div>` : ""}
          <div class="arow"><div class="grow">Same ship again after<div class="sub">it left and came back</div></div><input type="number" data-set="cooldownHours" value="${esc(s.cooldownHours)}" min="1" max="168"> h</div>
          ${routes("ships", s.channels)}
        </div>
        <div class="panel"><h4>Harbours to watch</h4>
          <div class="chips">${locs.map((l) => `<button data-act="harbour" data-h="${esc(l.name)}" class="${s.harbours.includes(l.name) ? "on" : ""}">${esc(l.name)}</button>`).join("")}</div>
          <div class="fnote">Tap to turn on or off. Add or remove locations with <i>Manage locations…</i> in the location list.</div>
        </div>
      </div>
      <div class="panel"><h4>Watched ships</h4>
        ${(s.watch || []).length ? `<div class="chips">${s.watch.map((w) => `<button data-act="unwatch" data-m="${w.mmsi}" class="on" title="Stop watching">⭐ ${esc(w.name || `MMSI ${w.mmsi}`)} ✕</button>`).join("")}</div>` : ""}
        <div class="fnote">${(s.watch || []).length ? "These alert whenever they arrive at or leave a harbour above (harbour and departure circles), whatever their type. Tap one to stop watching it." : "None yet. Tap <b>Watch</b> on a ship's Vessel tab to be alerted whenever it arrives at or leaves a harbour above, whatever its type."}</div>
      </div>
      <div class="panel"><h4>Tide alerts</h4>
        ${sw("tides.enabled", t.enabled, "High / low tide alerts", "a notification before each predicted high or low tide at the stations you pick below")}
        ${t.enabled ? `
        <div class="arow"><div class="grow">Notify<div class="sub">before each tide, once per tide</div></div><input type="number" data-set="tides.minutesBefore" value="${esc(t.minutesBefore)}" min="5" max="360" step="5"> min</div>
        <div class="arow"><div class="grow">Which tides</div><div class="chips">${["high", "low"].map((e) => `<button data-act="tideev" data-e="${e}" class="${t.events.includes(e) ? "on" : ""}"><ha-icon icon="${e === "high" ? "mdi:arrow-up-bold" : "mdi:arrow-down-bold"}"></ha-icon>${e === "high" ? "High tide" : "Low tide"}</button>`).join("")}</div></div>
        ${routes("tides", t.channels)}
        <div class="chips" style="margin-top:10px">${tideSt.map((x) => `<button data-act="tidest" data-id="${esc(x.id)}" data-n="${esc(x.name)}" class="${t.stations.some((y) => y.id === x.id) ? "on" : ""}">${esc(x.name)}</button>`).join("") || `<span class="muted" style="font-size:.85em">No tide stations yet</span>`}</div>
        <div class="fnote">${t.stations.length ? "" : "<b>Pick at least one station.</b> "}Tap a station to turn its alerts on or off. These are the Tides tab's stations: change that list with the pencil on the Tides tab.</div>` : ""}
      </div>
      <div class="panel"><h4>Recent alerts</h4>
        ${(this._alerts || []).map((a) => `<div class="arow"><span class="muted" style="font-size:.78em;min-width:92px">${new Date(a.t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</span>
          <ha-icon icon="${icon[a.kind] || "mdi:bell"}" style="--mdc-icon-size:20px;color:var(--primary-color)"></ha-icon>
          <div class="grow">${esc(a.title)}${a.sent === false ? ` <span class="pill bad">not delivered</span>` : ""}<div class="sub" style="white-space:pre-line">${esc(a.message)}</div></div></div>`).join("") || `<div class="muted" style="font-size:.88em">None yet</div>`}
      </div>`;
  }

  _renderHead() {
    if (!this._built) return;
    const st = this.$("state"), s = this._status;
    if (this._err) {
      st.className = "pill bad";
      st.textContent = "Can't reach ais-monitor";
      st.title = this._err;
    } else if (s && !s.ok) {
      st.className = "pill warn";
      st.textContent = s.error ? "AIS feed problem" : "AIS feed quiet";
      st.title = s.error || "No AIS messages in the last 2 minutes";
    } else if (this._vessels) {
      st.className = "pill ok";
      st.textContent = `${this._vessels.length} closest of ${this._total ?? "?"}`;
      st.title = "";
    }
    const sel = this.$("loc"), locs = s?.locations || [], cur = this._center();
    const opts = locs.map((l) => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join("") +
      (this._loc.startsWith("pt:") ? `<option value="${esc(this._loc)}">Map centre (${esc(this._loc.slice(3))})</option>` : "") +
      `<option value="__map">Centre of the map…</option>${this._auth?.admin === false ? "" : `<option value="__manage">Manage locations…</option>`}`;
    if (sel.dataset.o !== opts) {
      sel.innerHTML = opts;
      sel.dataset.o = opts;
    }
    sel.value = this._loc.startsWith("pt:") ? this._loc : cur?.name || "";
    this.$("meta").dataset.ww = s?.worldwide ? "1" : "";
    this.$("meta").innerHTML = s ? `<span>${num(s.vessels)} vessels ${s.worldwide ? "worldwide" : "in the area"}</span><span>${s.ok ? "● live" : "○"} ${esc(s.provider || "aisstream.io")}</span>` : "";
    if (s?.provider && this.$("aisp")) {
      this.$("aisp").textContent = s.provider;
      this.$("aisp").href = /aisstream/.test(s.provider) ? "https://aisstream.io" : /open waters/i.test(s.provider) ? "https://openwaters.io/ais/" : "#";
    }
    this.$("n-list").textContent = this._vessels?.length || "";
    const v = this._sel && (this._byMmsi?.get(this._sel) || this._selData);
    this.$("n-vessel").textContent = v ? v.name || v.mmsi : "";
  }

  _landmarks() {
    const m = this._config.markers;
    if (m === false) return [];
    return [...WRECKS.filter((x) => this._wrecks.has(x.kind)), ...(Array.isArray(m) ? m.filter((x) => isFinite(x?.lat) && isFinite(x?.lon)) : [])];
  }

  _tag(v) {
    const c = CLASS[v.cls] || CLASS.unk;
    const label = v.cls === "mil" && v.navy ? v.navy : c.l;
    return `<span class="ctag" style="--c:${c.c}" title="${esc(v.sub || c.l)}"><ha-icon icon="${c.i}"></ha-icon>${esc(label)}</span>`;
  }

  // ---- map -----------------------------------------------------------------------------------

  _size() {
    const el = this.$("map");
    return [el.clientWidth, el.clientHeight];
  }
  // Default view: the location in the middle, zoomed to fit most of the listed vessels (the closest 80%).
  _defaultView() {
    const [w, h] = this._size(), c = this._center();
    if (!c || !w) return null;
    const ds = this._vessels.map((v) => v.dist || 0).sort((a, b) => a - b);
    const far = ds.length ? ds[Math.floor((ds.length - 1) * 0.8)] : 5;
    const r = Math.min(Math.max(...this._config.rings), Math.max(1, far * 1.15));
    const span = Math.abs(my(destPoint(c.lat, c.lon, 0, r)[0]) - my(c.lat));
    const z = Math.max(3, Math.min(16, Math.log2((Math.min(w, h) / 2 - 24) / (span * 256))));
    return { x: mx(c.lon), y: my(c.lat), z };
  }
  _pt(lat, lon, v, w, h) {
    const S = 256 * 2 ** v.z;
    return [(mx(lon) - v.x) * S + w / 2, (my(lat) - v.y) * S + h / 2];
  }
  // Closest zoom: the gray canvas has tiles to 16 (shown up to 17, scaled); the imagery goes to 19.
  _maxZ() {
    return this._sat ? 19 : 17;
  }

  _zoomBy(dz, px, py) {
    const [w, h] = this._size();
    const v = this._view || this._defaultView();
    if (!v) return;
    const z = Math.max(3, Math.min(this._maxZ(), v.z + dz));
    if (Math.abs(z - v.z) < 1e-3) return;
    if (px === undefined) [px, py] = [w / 2, h / 2];
    const S = 256 * 2 ** v.z, S2 = 256 * 2 ** z;
    const ux = v.x + (px - w / 2) / S, uy = v.y + (py - h / 2) / S;
    this._view = { x: ux - (px - w / 2) / S2, y: uy - (py - h / 2) / S2, z };
    this._frame();
  }
  _frame() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._renderMap();
    });
  }
  _initMapInput() {
    const el = this.$("map");
    const pts = new Map();
    let moved = 0, pinch = null;
    const skip = (e) => e.target.closest(".ctrls, .pop, .attr, .fpanel");
    el.addEventListener("pointerdown", (e) => {
      if (skip(e)) return;
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      }
    });
    el.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      const [px, py] = pts.get(e.pointerId);
      const dx = e.clientX - px, dy = e.clientY - py;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      const v = this._view || (this._view = this._defaultView());
      if (!v) return;
      if (pts.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved < 4) return;
        el.classList.add("drag");
        const S = 256 * 2 ** v.z;
        v.x -= dx / S;
        v.y -= dy / S;
        this._frame();
      } else if (pts.size === 2 && pinch) {
        moved = 99;
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const r = el.getBoundingClientRect();
        this._zoomBy(Math.log2(d / pinch), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
        pinch = d;
      }
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      el.classList.remove("drag");
      if (pts.size === 0 && moved < 4 && e.type === "pointerup") {
        const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        let best = null, bd = 22;
        for (const [m, px, py] of this._hits || []) {
          const d = Math.hypot(px - x, py - y);
          if (d < bd) (bd = d), (best = m);
        }
        if (typeof best === "string") {
          this._select(null);
          this._lm = Number(best.slice(3));
          this._renderPop();
        } else this._select(best);
      }
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => {
      if (e.target.closest(".pop, .fpanel")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      this._zoomBy(Math.max(-0.5, Math.min(0.5, -px / 250)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    el.addEventListener("dblclick", (e) => {
      if (skip(e)) return;
      const r = el.getBoundingClientRect();
      this._zoomBy(1, e.clientX - r.left, e.clientY - r.top);
    });
  }

  // Esri's gray canvas basemap, or World Imagery when satellite is on (free, no key), plus labels; tiles from the nearest whole zoom, scaled.
  _renderTiles(v, w, h) {
    const box = this.$("tiles");
    if (!this._tiles) this._tiles = new Map();
    const tz = Math.max(0, Math.min(this._sat ? 19 : 16, Math.round(v.z))), n = 2 ** tz;
    const S = 256 * 2 ** v.z, T = S / n;
    const x0 = Math.floor((v.x * S - w / 2) / T), x1 = Math.floor((v.x * S + w / 2) / T);
    const y0 = Math.max(0, Math.floor((v.y * S - h / 2) / T)), y1 = Math.min(n - 1, Math.floor((v.y * S + h / 2) / T));
    const shade = this._dark ? "Dark" : "Light";
    const keep = new Set();
    const src = (layer) => this._sat
      ? (layer === "Base" ? "World_Imagery" : "Reference/World_Boundaries_and_Places")
      : `Canvas/World_${shade}_Gray_${layer}`;
    for (const layer of ["Base", "Reference"]) {
      for (let tx = x0; tx <= x1; tx++) {
        for (let ty = y0; ty <= y1; ty++) {
          const wx = ((tx % n) + n) % n, key = `${this._sat ? "s" : shade}/${layer}/${tz}/${tx}/${ty}`;
          keep.add(key);
          let img = this._tiles.get(key);
          if (!img) {
            img = document.createElement("img");
            img.alt = "";
            img.decoding = "async";
            img.style.zIndex = layer === "Base" ? 0 : 1;
            img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/${src(layer)}/MapServer/tile/${tz}/${ty}/${wx}`;
            this._tiles.set(key, img);
            box.appendChild(img);
          }
          const left = Math.round(tx * T - v.x * S + w / 2), top = Math.round(ty * T - v.y * S + h / 2);
          img.style.transform = `translate(${left}px, ${top}px)`;
          img.style.width = img.style.height = `${Math.round((tx + 1) * T - v.x * S + w / 2) - left}px`;
        }
      }
    }
    for (const [k, img] of this._tiles) if (!keep.has(k)) (img.remove(), this._tiles.delete(k));
  }

  _renderMap() {
    if (!this._built || this._tab !== "map") return;
    const [w, h] = this._size();
    if (!w || !h) return;
    const v = this._view || this._defaultView();
    if (!v) return;
    const map = this.$("map");
    const dk = this._dark || this._sat;
    map.style.setProperty("--sh-ring", dk ? "rgba(140,170,255,.5)" : "rgba(40,70,160,.45)");
    map.style.setProperty("--sh-ring-t", dk ? "#b4c6ff" : "#28469f");
    map.style.setProperty("--sh-halo", dk ? "rgba(0,0,0,.85)" : "rgba(255,255,255,.9)");
    map.style.setProperty("--sh-text", dk ? "#f2f2f2" : "#1d1d1d");
    map.style.setProperty("--sh-text2", dk ? "#c9c9c9" : "#444");
    this._renderTiles(v, w, h);
    this.$("lbl").classList.toggle("on", this._labels);
    this.$("sat").classList.toggle("on", this._sat);
    const P = (lat, lon) => this._pt(lat, lon, v, w, h);
    const inView = ([x, y], m = 40) => x > -m && y > -m && x < w + m && y < h + m;
    let g = "";
    const c = this._center();
    if (c) {
      for (const r of this._config.rings) {
        let d = "";
        for (let b = 0; b <= 360; b += 6) {
          const [x, y] = P(...destPoint(c.lat, c.lon, b, r));
          d += `${b ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
        }
        g += `<path class="ring" d="${d}Z"/>`;
        const [lx, ly] = P(...destPoint(c.lat, c.lon, 0, r));
        if (inView([lx, ly], 0)) g += `<text class="ringl" x="${lx + 4}" y="${ly - 4}">${r} nm</text>`;
      }
      const [cx, cy] = P(c.lat, c.lon);
      g += `<g transform="translate(${cx},${cy})"><circle r="7" fill="none" stroke="var(--primary-color)" stroke-width="2.5"/><circle r="2.5" fill="var(--primary-color)"/></g>`;
    }
    // Selected vessel's track (last 2 h).
    const sd = this._selData;
    if (sd?.track?.length > 1) {
      g += `<path class="trk" d="${sd.track.map((p, i) => {
        const [x, y] = P(p.lat, p.lon);
        return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join("")}"/>`;
    }
    this._hits = [];
    this._landmarks().forEach((m, i) => {
      const p = P(m.lat, m.lon);
      if (!inView(p)) return;
      this._hits.push(["lm:" + i, p[0], p[1]]);
      const on = this._lm === i;
      g += `<g class="lm" transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})">`;
      if (on) g += `<circle class="selring" r="13"/>`;
      const col = WRECK_KINDS[m.kind]?.c || "#8e1b1b", year = m.year || (m.date || m.sub || "").replace(/^.*?(\d{4}).*$/, "$1");
      g += `<path d="M0,-7L7,0L0,7L-7,0Z" fill="${col}" stroke="#fff" stroke-width="1.5"/><circle r="1.8" fill="#fff"/>`;
      if (on || (this._labels && (v.z >= 4.5 || !m.kind))) g += `<text class="lbl" x="11" y="-1">${esc(m.name)}</text><text class="lbl2" x="11" y="11">${esc(year)}</text>`;
      g += `</g>`;
    });
    const shown = (x) => !this._fCls.size || this._fCls.has(x.cls) || x.mmsi === this._sel;
    const all = [...(this._byMmsi || new Map()).values()];
    const list = all.filter((x) => x.lat !== undefined && shown(x)).sort((a, b) => (a.mmsi === this._sel) - (b.mmsi === this._sel));
    const far = v.z < 7; // zoomed far out: plain dots, no labels
    for (const x of list) {
      const p = P(x.lat, x.lon);
      if (!inView(p)) continue;
      const isSel = x.mmsi === this._sel, col = (CLASS[x.cls] || CLASS.unk).c;
      const stopped = x.status === 1 || x.status === 5 || (x.sog ?? 0) < 0.5;
      const rot = x.hdg ?? x.cog ?? 0;
      const sc = Math.max(0.8, Math.min(1.8, (x.length || 60) / 100));
      this._hits.push([x.mmsi, p[0], p[1]]);
      g += `<g transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})"${x.posAge > 900 ? ` opacity=".5"` : ""}>`;
      if (isSel) g += `<circle class="selring" r="${14 * sc}"/>`;
      if (this._flash?.mmsi === x.mmsi && Date.now() < this._flash.until)
        g += `<circle r="16" fill="none" stroke="var(--primary-color)" stroke-width="3"><animate attributeName="r" values="12;42" dur="1.1s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="1.1s" repeatCount="indefinite"/></circle>`;
      g += far && !isSel
        ? `<circle r="2.6" fill="${col}"/>`
        : stopped
        ? `<circle r="${(4.5 * sc).toFixed(1)}" fill="${col}" stroke="${this._dark || this._sat ? "#000" : "#222"}" stroke-width="1"/>`
        : `<path d="${HULL}" transform="rotate(${Math.round(rot)}) scale(${sc.toFixed(2)})" fill="${col}" stroke="${this._dark || this._sat ? "#000" : "#222"}" stroke-width=".9"/>`;
      // Stopped vessels crowd a harbour: label them only when zoomed in (or selected).
      if (isSel || (this._labels && (stopped ? v.z >= 13 : v.z >= 9))) {
        g += `<text class="lbl" x="${10 * sc + 3}" y="-1">${esc(x.name || x.mmsi)}</text>`;
        if (!stopped || isSel) g += `<text class="lbl2" x="${10 * sc + 3}" y="11">${x.sog != null ? `${num(x.sog, 1)} kn` : ""}${x.dest && !stopped ? ` → ${esc(x.dest)}` : ""}</text>`;
      }
      g += `</g>`;
    }
    this.$("ov").innerHTML = g;
    this.$("inview").textContent = this._viewTotal !== undefined ? `${num(this._viewTotal)} in view${this._viewVessels && this._viewVessels.length < this._viewTotal ? ` (${num(this._viewVessels.length)} drawn)` : ""}` : "";
    this._renderPop();
    this._renderFilter();
    this._scheduleView();
  }

  _renderFilter() {
    const on = this._fCls.size > 0, badge = this.$("fbadge");
    badge.classList.toggle("on", on);
    badge.textContent = on ? this._fCls.size : "";
    this.$("flt").classList.toggle("on", !!this._fOpen);
    const panel = this.$("fpanel");
    panel.classList.toggle("on", !!this._fOpen);
    if (!this._fOpen) return;
    const cc = {};
    const all = [...(this._byMmsi || new Map()).values()];
    for (const x of all) cc[x.cls] = (cc[x.cls] || 0) + 1;
    const shown = all.filter((x) => !on || this._fCls.has(x.cls)).length;
    const html = `<h5>Show on the map${on ? `<a data-f="reset">Show all</a>` : ""}<a data-f="close" style="${on ? "margin-left:10px" : ""}">Close</a></h5>
      <div class="chips">${CLASSES.filter(([k]) => cc[k] || this._fCls.has(k)).map(([k, l, i, col]) =>
        `<button data-f="cls" data-v="${k}" class="${this._fCls.has(k) ? "on" : ""}" style="--c:${col}"><ha-icon icon="${i}"></ha-icon>${l} <span class="n">${cc[k] || 0}</span></button>`).join("")}</div>
      <div class="fnote">${on ? `Showing ${shown} of ${all.length}. ` : ""}The selected vessel always stays visible.</div>
      ${this._config.markers === false ? "" : `<h5>Wrecks</h5>
      <div class="chips">${Object.entries(WRECK_KINDS).map(([k, w]) =>
        `<button data-f="wreck" data-v="${k}" class="${this._wrecks.has(k) ? "on" : ""}" style="--c:${w.c}"><ha-icon icon="${w.i}"></ha-icon>${w.l} <span class="n">${WRECKS.filter((x) => x.kind === k).length}</span></button>`).join("")}</div>
      <div class="fnote">Major shipwrecks and naval losses; tap a ◆ for its story.</div>`}`;
    if (html !== this._fHtml) panel.innerHTML = this._fHtml = html;
  }

  _renderPop() {
    const pop = this.$("pop");
    const x = this._sel && (this._byMmsi?.get(this._sel) || this._selData);
    const m = !x && this._lm != null ? this._landmarks()[this._lm] : null;
    pop.classList.toggle("on", !!(x || m));
    if (m) {
      const c = this._center(), d = c && distNm(c.lat, c.lon, m.lat, m.lon), b = c && bearing(c.lat, c.lon, m.lat, m.lon);
      pop.innerHTML = `
        <div class="nm"><ha-icon icon="${WRECK_KINDS[m.kind]?.i || "mdi:map-marker-star"}" style="color:${WRECK_KINDS[m.kind]?.c || "#c62828"}"></ha-icon>${esc(m.name)}<ha-icon class="x" icon="mdi:close" data-act="close"></ha-icon></div>
        <div class="sub">${esc(m.kind ? `${m.kind === "naval" ? "Naval loss" : "Shipwreck"} · ${m.date}` : m.sub || "")}</div>
        ${m.note ? `<div class="lmnote">${esc(m.note)}</div>` : ""}
        <div class="kv">
          ${m.lost ? `<div><span>Lives lost</span><b>${esc(m.lost)}</b></div>` : ""}
          <div><span>Position${m.approx ? " (approx.)" : ""}</span><b>${m.approx ? "~" : ""}${Math.abs(m.lat).toFixed(m.approx ? 2 : 4)}°${m.lat < 0 ? "S" : "N"} ${Math.abs(m.lon).toFixed(m.approx ? 2 : 4)}°${m.lon < 0 ? "W" : "E"}</b></div>
          ${d != null ? `<div><span>From ${esc(c.name || "the location")}</span><b>${num(d)} nm ${compass(b)}</b></div>` : ""}
        </div>`;
      return;
    }
    if (!x) return;
    pop.innerHTML = `
      <div class="nm"><span>${flagEmoji(x.flag)}</span>${esc(x.name || x.mmsi)}${this._tag(x)}<ha-icon class="x" icon="mdi:close" data-act="close"></ha-icon></div>
      <div class="sub">${esc([x.sub && x.sub !== CLASS[x.cls]?.l ? x.sub : x.typeLabel, x.length ? `${x.length} m` : ""].filter(Boolean).join(" · ")) || "&nbsp;"}</div>
      <div class="kv">
        <div><span>Status</span><b>${esc(STATUS[x.status] || (x.sog > 0.5 ? "Moving" : x.sog != null ? "Stopped" : "–"))}</b></div>
        <div><span>Speed</span><b>${x.sog != null ? `${num(x.sog, 1)} kn` : "–"}</b></div>
        <div><span>Course</span><b>${x.cog != null ? `${num(x.cog)}°` : "–"}</b></div>
        <div><span>Distance</span><b>${num(x.dist, 1)} nm</b></div>
        <div><span>Bearing</span><b>${x.brg != null ? `${x.brg}° ${compass(x.brg)}` : "–"}</b></div>
        <div><span>Heading to</span><b>${esc(x.dest || "–")}</b></div>
      </div>
      <div class="acts"><button class="btn pri" data-act="details"><ha-icon icon="mdi:information-outline"></ha-icon>Vessel details</button>
        <button class="btn" data-act="bridge"><ha-icon icon="mdi:ship-wheel"></ha-icon>Bridge view</button></div>`;
  }

  // ---- list ----------------------------------------------------------------------------------

  _renderList() {
    if (!this._built || this._tab !== "list") return;
    const vs = this._vessels || [];
    const counts = {};
    for (const v of vs) counts[v.cls] = (counts[v.cls] || 0) + 1;
    if (this._listCls !== "all" && !counts[this._listCls]) this._listCls = "all";
    const f = this._listCls;
    this.$("lchips").innerHTML = `<button data-c="all" class="${f === "all" ? "on" : ""}">All <span class="n">${vs.length}</span></button>` +
      CLASSES.filter(([k]) => counts[k]).map(([k, l, i, col]) => `<button data-c="${k}" class="${f === k ? "on" : ""}" style="--c:${col}"><ha-icon icon="${i}"></ha-icon>${l} <span class="n">${counts[k]}</span></button>`).join("");
    const cols = [["pin", ""], ["name", "Vessel"], ["cls", "Class"], ["type", "Type"], ["status", "Status"], ["sog", "Speed", 1], ["cog", "Course", 1],
      ["dist", "Dist", 1], ["dest", "Destination"], ["len", "Length", 1], ["seen", "Seen", 1]];
    const key = (v, k) => {
      switch (k) {
        case "name": return v.name || "~" + v.mmsi;
        case "cls": return CLASSES.findIndex(([c]) => c === v.cls);
        case "type": return v.sub || v.typeLabel || "~";
        case "status": return STATUS[v.status] || "~";
        case "sog": return v.sog ?? -1;
        case "cog": return v.cog ?? -1;
        case "dist": return v.dist ?? 1e9;
        case "dest": return v.dest || "~";
        case "len": return v.length ?? -1;
        case "seen": return v.posAge ?? 1e9;
      }
    };
    const k = this._sort, dir = this._sortDir;
    const rows = vs.filter((v) => f === "all" || v.cls === f).sort((a, b) => {
      const x = key(a, k), y = key(b, k);
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir;
    });
    this.$("lhead").innerHTML = `<tr>${cols.map(([c, l, r]) => (c === "pin" ? `<th class="pin"></th>` :
      `<th data-k="${c}" class="${r ? "r" : ""}${c === k ? " on" : ""}">${l}${c === k ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`)).join("")}</tr>`;
    this.$("lbody").innerHTML = rows.map((v) => `<tr data-m="${v.mmsi}" class="${v.mmsi === this._sel ? "sel" : ""}${v.posAge > 900 ? " stale" : ""}">
        <td class="pin"><button data-act="locate" data-m="${v.mmsi}" title="Show on the map"><ha-icon icon="mdi:map-marker-radius"></ha-icon></button></td>
        <td><span class="fl" title="${esc(country(v.flag))}">${flagEmoji(v.flag)}</span><b>${esc(v.name || "")}</b>${v.name ? "" : `<span class="muted">${v.mmsi}</span>`}${(this._settings?.watch || []).some((w) => w.mmsi === v.mmsi) ? ` <span title="Watched">⭐</span>` : ""}</td>
        <td>${this._tag(v)}</td>
        <td>${esc(v.sub && v.sub !== CLASS[v.cls]?.l ? v.sub : v.typeLabel)}</td>
        <td>${esc(STATUS[v.status] || "")}</td>
        <td class="r">${v.sog != null ? num(v.sog, 1) : ""}</td>
        <td class="r">${v.cog != null && (v.sog ?? 0) >= 0.5 ? `${num(v.cog)}°` : ""}</td>
        <td class="r">${num(v.dist, 1)}</td>
        <td>${esc(v.dest)}</td>
        <td class="r">${v.length ? `${v.length} m` : ""}</td>
        <td class="r">${ago(v.posAge)}</td></tr>`).join("") || `<tr><td colspan="${cols.length}" class="muted">No vessels yet</td></tr>`;
    const c = this._center();
    this.$("lfoot").textContent = `The ${vs.length} closest vessels to ${c?.name || "the location"} (of ${num(this._total)} ${this._status?.worldwide ? "worldwide" : "in the area"}). Speeds in knots, distances in nm. Tap a row for details, or 📍 for the map. Vessel types fill in as ships send them (every ~6 min).`;
  }

  // ---- vessel --------------------------------------------------------------------------------

  _renderVessel() {
    if (!this._built || this._tab !== "vessel") return;
    // The Watch button needs the alert settings (owner only); fetch them once if the Alerts tab hasn't yet.
    if (!this._settings && !this._setLoad && this._auth?.admin !== false) {
      this._setLoad = true;
      this._mon("/api/settings").then((st) => ((this._settings = st), this._renderVessel()), () => {}).finally(() => (this._setLoad = false));
    }
    const box = this.$("vessel");
    const v = this._sel && { ...(this._selData || {}), ...(this._byMmsi?.get(this._sel) || {}) };
    if (!v?.mmsi) {
      const near = this._vessels.filter((x) => x.name).slice(0, 8);
      box.innerHTML = `<div class="empty"><ha-icon icon="mdi:ferry" style="--mdc-icon-size:40px"></ha-icon><div style="margin-top:8px">Pick a vessel on the map or in the list${near.length ? ", or one of the closest:" : "."}</div>
        <div class="picks">${near.map((x) => `<button class="btn" data-act="pick" data-m="${x.mmsi}">${flagEmoji(x.flag)} ${esc(x.name)} <span class="muted">${num(x.dist, 1)} nm</span></button>`).join("")}</div></div>`;
      return;
    }
    const tile = (l, val, s) => `<div class="tile"><div class="l">${l}</div><div class="v">${val}</div><div class="s">${s || "&nbsp;"}</div></div>`;
    const eta = etaDate(v.eta);
    const status = STATUS[v.status] || (v.sog > 0.5 ? "Moving" : v.sog != null ? "Stopped" : "–");
    const sub = v.sub && v.sub !== CLASS[v.cls]?.l ? v.sub : v.typeLabel;
    box.innerHTML = `
      <div class="vhead"><div class="vflag" title="${esc(country(v.flag))}">${flagEmoji(v.flag) || "🚢"}</div>
        <div><div class="vname">${esc(v.name || `MMSI ${v.mmsi}`)}${this._tag(v)}<span class="pill dim">${esc(status)}</span></div>
          <div class="vsub">${esc([sub, v.length ? `${v.length} × ${v.beam || "?"} m` : "", v.draught ? `draught ${v.draught} m` : "", country(v.flag)].filter(Boolean).join(" · "))}</div>
          <div class="vsub">MMSI ${v.mmsi}${v.imo ? ` · IMO ${v.imo}` : ""}${v.callsign ? ` · callsign ${esc(v.callsign)}` : ""}${v.classB ? " · class B transponder" : ""}</div></div></div>
      <div class="vphoto" data-photo>${this._photoHtml(this._photoCache?.get(v.mmsi)?.p)}</div>
      <div class="tiles">
        ${tile("Speed", v.sog != null ? `${num(v.sog, 1)}<small>kn</small>` : "–", v.sog != null ? `${num(v.sog * 1.852, 1)} km/h` : "")}
        ${tile("Course", v.cog != null ? `${num(v.cog)}°` : "–", v.hdg != null ? `heading ${v.hdg}° ${compass(v.hdg)}` : "")}
        ${tile("Distance", v.dist != null ? `${num(v.dist, 1)}<small>nm</small>` : "–", v.brg != null ? `${v.brg}° ${compass(v.brg)} of ${esc(this._center()?.name || "the location")}` : "")}
        ${tile("Destination", esc(v.dest || "–"), "as reported by the crew")}
        ${tile("ETA", eta ? eta.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "–", eta ? "reported, your local time" : "")}
        ${tile("Size", v.length ? `${v.length}<small>m</small>` : "–", v.beam ? `beam ${v.beam} m` : "")}
        ${tile("Draught", v.draught ? `${v.draught}<small>m</small>` : "–", "maximum, as reported")}
        ${tile("Last position", ago(v.posAge), v.staticAge != null ? `details ${ago(v.staticAge)} ago` : "no details yet")}
      </div>
      <div class="panel"><h4>Speed, last 2 hours (kn)</h4><div class="ch" id="c-sog"></div></div>
      <div class="acts" style="margin-top:12px">
        <button class="btn pri" data-act="locate" data-m="${v.mmsi}"><ha-icon icon="mdi:map-marker-radius"></ha-icon>Show on map</button>
        ${this._settings && this._auth?.admin !== false ? (() => {
          const w = (this._settings.watch || []).some((x) => x.mmsi === v.mmsi);
          return `<button class="btn${w ? " pri" : ""}" data-act="watch" data-m="${v.mmsi}" data-n="${esc(v.name || "")}" title="${w ? "Stop alerting for this ship" : "Alert me whenever this ship arrives at or leaves a watched harbour"}"><ha-icon icon="${w ? "mdi:star" : "mdi:star-outline"}"></ha-icon>${w ? "Watching" : "Watch"}</button>`;
        })() : ""}
        <a class="btn" href="https://www.marinetraffic.com/en/ais/details/ships/mmsi:${v.mmsi}" target="_blank" rel="noreferrer"><ha-icon icon="mdi:open-in-new"></ha-icon>MarineTraffic</a>
        <a class="btn" href="https://www.vesselfinder.com/vessels/details/${v.imo || v.mmsi}" target="_blank" rel="noreferrer"><ha-icon icon="mdi:open-in-new"></ha-icon>VesselFinder</a>
        <a class="btn" href="https://www.myshiptracking.com/vessels/mmsi-${v.mmsi}" target="_blank" rel="noreferrer"><ha-icon icon="mdi:open-in-new"></ha-icon>MyShipTracking</a>
        <a class="btn" data-cm style="display:none" target="_blank" rel="noreferrer"><ha-icon icon="mdi:open-in-new"></ha-icon>CruiseMapper</a>
      </div>`;
    this._cruiseMapper(v, box.querySelector("[data-cm]"));
    this._fillPhoto(v.mmsi, box.querySelector("[data-photo]"));
    this._spark(this.$("c-sog"), (v.track || []).filter((p) => p.sog != null).map((p) => ({ t: p.t / 1000, v: p.sog })));
  }

  // CruiseMapper (itineraries, schedules, deck plans) for passenger ships it knows: the monitor looks the name up (an
  // older monitor without /api/cruisemapper just leaves the button hidden). Remembered per vessel.
  async _cruiseMapper(v, a) {
    if (!a || !(v.type >= 60 && v.type <= 69) || !v.name) return;
    this._cm = this._cm || new Map();
    let url = this._cm.get(v.mmsi);
    if (url === undefined) {
      try {
        url = (await this._mon(`/api/cruisemapper?name=${encodeURIComponent(v.name)}`))?.url || null;
      } catch (e) {
        url = null;
      }
      this._cm.set(v.mmsi, url);
    }
    if (url && a.isConnected) (a.href = url), (a.style.display = "");
  }

  // A photo of the ship (Wikidata / Wikimedia Commons, through the monitor's /api/photo; an older monitor has none and
  // the space stays empty). Remembered per vessel for the card's life, so re-renders don't flicker or ask again.
  photo(mmsi) {
    this._photoCache = this._photoCache || new Map();
    let c = this._photoCache.get(mmsi);
    if (!c) {
      c = { p: undefined };
      c.req = this._mon(`/api/photo/${mmsi}`).then((d) => (c.p = d?.url ? d : null), () => (c.p = null));
      this._photoCache.set(mmsi, c);
    }
    return c.p !== undefined ? Promise.resolve(c.p) : c.req;
  }

  _photoHtml(p) {
    if (!p?.url) return "";
    const cap = [p.file, p.date && !String(p.file).includes(p.date) && p.date, p.credit && `© ${p.credit}`, p.license].filter(Boolean).map(esc).join(" · ");
    return `<a href="${esc(p.full || p.url)}" target="_blank" rel="noreferrer" title="Open the full-size photo"><img src="${esc(p.url)}" alt="${esc(p.file || "Photo of the ship")}" loading="lazy"></a>
      <div class="cap">${cap} · <a href="${esc(p.page || p.full || p.url)}" target="_blank" rel="noreferrer">Wikimedia Commons</a>. May show the ship under an earlier name or livery.</div>`;
  }

  async _fillPhoto(mmsi, el) {
    if (!el || el.firstChild) return;
    const p = await this.photo(mmsi);
    if (el.isConnected && !el.firstChild && this._sel === mmsi) el.innerHTML = this._photoHtml(p);
  }

  _spark(el, pts) {
    if (pts.length < 2) {
      el.innerHTML = `<div class="muted" style="font-size:.85em;padding:24px 0;text-align:center">Not enough track yet</div>`;
      return;
    }
    const W = Math.max(260, el.clientWidth || 300), H = 120, pad = { l: 34, r: 8, t: 6, b: 18 };
    const t0 = pts[0].t, t1 = Math.max(pts[pts.length - 1].t, t0 + 60);
    const hi = Math.max(2, ...pts.map((p) => p.v)) * 1.1;
    const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r), y = (v) => pad.t + (1 - v / hi) * (H - pad.t - pad.b);
    const hh = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    let g = `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(0)}" y2="${y(0)}"/><text class="ax" x="${pad.l - 4}" y="${y(0) + 3}" text-anchor="end">0</text>`;
    g += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(hi / 1.1)}" y2="${y(hi / 1.1)}"/><text class="ax" x="${pad.l - 4}" y="${y(hi / 1.1) + 3}" text-anchor="end">${num(hi / 1.1, 1)}</text>`;
    g += `<text class="ax" x="${pad.l}" y="${H - 4}">${hh(t0)}</text><text class="ax" x="${W - pad.r}" y="${H - 4}" text-anchor="end">${hh(t1)}</text>`;
    g += `<polyline fill="none" stroke="var(--primary-color)" stroke-width="2" points="${pts.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"/>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${g}</svg>`;
  }
}

customElements.define("ships-card", ShipsCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "ships-card",
  name: "Ships",
  description: "AIS vessels closest to a location (from ais-monitor / Open Waters AIS): map, list and vessel details, classified.",
});
