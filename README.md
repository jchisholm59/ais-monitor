# ais-monitor + Ships card

**Marine traffic, live from AIS: the vessels closest to a place you choose. A Home Assistant card, or a dashboard on
its own in any browser.**

The companion to [adsb-monitor](https://github.com/jchisholm59/adsb-monitor) (aircraft), in the same style.

![Map: Halifax Harbour with a cruise ship selected, vessels coloured by class](docs/map.png)

![Bridge tab: from Queen Mary 2's bridge at anchor in Halifax Harbour, looking at downtown Halifax and Georges Island, with Norwegian Breakaway and Sapphire Princess alongside and the harbour ferries and traffic labelled](docs/bridge.jpg)

![Follow view, Side: Zuiderdam (285 m) alongside at Halifax's cruise terminal, drawn with the cruise-ship model stretched to her AIS length and beam, downtown Halifax behind](docs/follow-cruise.jpg)

![Follow view, Above: the same berth from overhead, with Norwegian Jewel and Azamara Journey at the neighbouring piers in Google's 3D tiles](docs/follow-above.jpg)

![Follow view, Side: the tug Atlantic Maple (32 m) in the harbour, an Oceanex ro-ro ship and the container terminal behind](docs/follow-tug.jpg)

![Listen panel on the Map tab over Halifax Harbour: marine VHF from a Pi-SDR receiver, scanning on Ch 16 with the squelch at 13 dB, and the continuous Environment Canada weather broadcast on WX 21B lit but crossed out of the scan](docs/listen.jpg)

| Worldwide | Vessel details |
|---|---|
| ![Map zoomed out over Northern Europe, every vessel in view](docs/world.png) | ![Vessel tab: a cruise ship's flag, size, draught, destination and ETA](docs/vessel.png) |

| Satellite: the Halifax Explosion | Sable Island wrecks |
|---|---|
| ![Satellite view of Halifax Harbour with the SS Mont-Blanc (Halifax Explosion) marker and its story open](docs/satellite.png) | ![Sable Island, the Graveyard of the Atlantic, on satellite imagery with its wrecks and the story open](docs/sable.png) |

| North Atlantic wrecks | Halifax approaches: HMCS Esquimalt |
|---|---|
| ![Wrecks: major shipwrecks and naval losses across the North Atlantic, with the Titanic's story open and the filter's Wrecks section](docs/wrecks.png) | ![The approaches to Halifax on satellite imagery with HMCS Esquimalt's story open, near the SS Atlantic and the Halifax Explosion](docs/esquimalt.png) |

| Vessels | Locations | Alerts |
|---|---|---|
| ![Vessels tab: the 50 closest, with flags, classes and filter chips](docs/vessels.png) | ![Manage locations: a place search adding a new location](docs/locations.png) | ![Alerts tab: warships and cruise ships entering a harbour](docs/alerts.png) |

Two pieces:

- **`ships-card`**: a Lovelace card. The header has a **location list** (the list is measured from it; *Manage
  locations…* adds places by name search or the map centre, removes them and picks the default) and a **vessel search**
  (name, MMSI, IMO or callsign; flies the map to it). Tabs:
  - **Map**: every vessel in view as you pan and zoom (with `WORLDWIDE=true` and a key that allows it, anywhere the feed covers; thinned
    to the largest 1,500 when zoomed far out), as hulls pointing along their course when moving and dots when moored or
    at anchor, coloured by class, with range rings around the location, a class filter and a **satellite** button (satellite imagery by default; it switches to a plain gray map and back). The filter also shows **wrecks**: 43 major shipwrecks and naval losses (Titanic, Lusitania, the Halifax Explosion, Empress of Ireland, Sable Island's "Graveyard of the Atlantic", Hood, Bismarck, Arizona, Yamato…), each with its date, lives lost and story; positions marked approximate where the exact site isn't public. Tap one for a popup and its
    recent track.
  - **Vessels**: a sortable list with flag, class, type, status, speed, course, distance, destination, length and
    last seen. Filter chips by class; 📍 jumps to the vessel on the map.
  - **Vessel**: a photo of the ship when one can be found (see *Photos* below; with its photographer and licence, tap for
    full size), flag and country, name, class, type, size, draught, MMSI / IMO / callsign, speed, course and heading,
    distance and bearing from the location, the destination and ETA the crew reported, a speed chart, and links to
    MarineTraffic, VesselFinder and MyShipTracking, plus CruiseMapper (itineraries, schedules, deck plans) for
    cruise ships it knows: the monitor finds the page with CruiseMapper's own ship search and caches it.
  - **Bridge**: stand on the selected vessel's bridge. Its view over Google's photorealistic 3D world (CesiumJS,
    loaded only when you open the tab), driven by the live AIS: the camera sits at the ship's reported position, at a
    bridge height scaled from its length (from ~4 m on a small boat to ~45 m on the largest cruise ships), looking
    along its true heading, or its course over ground when it doesn't send one. Between reports (AIS is slower than
    ADS-B) it carries on at the reported speed and course and eases onto each new position, so the view glides
    rather than jumps. Other vessels show as dots in their class colours with names and speeds. A HUD with flag,
    name, type, length and destination, navigational status, a heading tape (with a yellow mark where it's actually
    going), speed and course over ground and the heading. Drag to look around, wheel to zoom, ◀ ▶ to hop between
    vessels. Ships don't report their pitch or roll, so the deck stays level.
    **Follow view** shows the ship itself in 3D, like the SkyAware card's Follow view (after FlightRadar24's 3D view):
    a realistic model for its AIS type (container ship, tanker, LNG carrier, bulk carrier, cruise ship, small or large
    ferry, warship, tug, pilot boat, fishing boat, sailing boat, motor yacht), stretched to the vessel's own reported
    length and beam, so a 290 m cruise ship and a 12 m sailboat are each to scale, with a wake when it's under way
    (wash astern, the Kelvin wedge from the bow, a bow wave, all scaled to size and speed). Drag to circle it, wheel or
    pinch to zoom, **View** for Behind, Side, Front, Above or Auto (a new angle every 12 s); the camera swings round
    astern of it as it turns. **Smooth** (on by default) shows the vessel 20 s behind live, on its real path between
    position reports, instead of estimating ahead. The models are CC BY 4.0 from Sketchfab ([CREDITS.md](CREDITS.md)),
    shipped in `dist/` (about 10 MB in all, each downloaded only when that kind of ship is followed, then cached);
    `ship_models: false` on the card uses simple ships drawn in code instead.
    Needs a free [Cesium ion](https://ion.cesium.com/) token: paste it into the tab once (it's saved to your Home
    Assistant profile; one already pasted into the [SkyAware card](https://github.com/jchisholm59/adsb-monitor)'s
    Cockpit tab is used too). Wants a decent GPU; fine on desktops and phones. It's the companion to that card's
    cockpit view, after [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view)'s. GEV's own cockpit
    flies aircraft only (selecting a vessel there flies the camera to it once, without following it; checked against
    its source in October 2026), so riding along on a ship's bridge, live on its real course, is this card's own.
  - **Listen** (optional, with a [Pi-SDR](https://github.com/jchisholm59/Pi-SDR) receiver): live marine VHF in the
    browser, from a panel on the Map tab that moves into the Bridge. A button per channel (Ch 16, harbour traffic,
    weather...) lights up the moment that channel is on the air; **Scan** follows whoever is talking, **Lock** or a tap
    stays on one, **SQL** is the squelch, and **⊘** keeps a channel out of the scan (the weather broadcast never stops).
    See `sdr` in [Configuration](#configuration).
  - **Port**: a log of the port calls at your home port (when each ship arrived, its berth, anchorage wait, time
    alongside, departure, where it came from and where it went next), the numbers by hour, day, month and year, and the
    regular services and cruise calendar worked out from it. See [Port](#port-calls-berths-and-schedule).
  - **Alerts**: phone alerts for **warships** and **cruise ships** (optionally Coast Guard ships) **entering a
    harbour**, and which harbours to watch; **tide alerts** before high and/or low tide at the Tides tab's stations.
    By Home Assistant, ntfy and/or email (Gmail).
- **`ais-monitor`**: a small always-on Node service (no dependencies) that holds one connection to
  [Open Waters AIS](https://openwaters.io/ais/), a free AIS feed that needs a token (it speaks aisstream.io's
  format; aisstream.io itself, which this used until 1.22, shuts down on 31 December 2026). It keeps a table of every
  vessel heard in the areas you choose, and serves the closest ones to the card. Your token stays on your server.

> **aisstream.io is shutting down on 31 December 2026** and no longer issues keys. From 1.23 the monitor uses
> [Open Waters](https://openwaters.io/ais/) instead: get a free token at
> [openwaters.io/ais/token](https://openwaters.io/ais/token/) (one click, no account), put it in `.env` as
> `AIS_KEY=ak1…` (the add-on: *AIS key*) and restart. An existing `AISSTREAM_KEY` keeps working until the shutdown.
> A free token covers up to 400 square degrees (e.g. 20° × 20°), plenty for a coast's worth of harbours, but not
> `WORLDWIDE=true`: with a personal token the monitor falls back to your locations' areas and says so in its status.

## Three ways to use it
| | In Home Assistant | As a Home Assistant add-on | On its own |
|---|---|---|---|
| **For** | any HA install | **HA OS** (or Supervised): everything on the HA box | anyone, no HA needed |
| **Open it** | a dashboard view with the `custom:ships-card` card | **Ships** in HA's sidebar (and the card, if you like) | **`http://<monitor>:7110/`** in any browser, or *Add to Home screen* on a phone |
| **Install** | the card from HACS (or by hand) + the monitor | add [`jchisholm59/ha-addons`](https://github.com/jchisholm59/ha-addons) to the Add-on Store, install **AIS Monitor** | the monitor: `git clone` + **`./install.sh`** (Node.js 22+, no dependencies) |
| **Settings** | the monitor's `.env` | the add-on's Configuration tab | `.env` (asked for by `install.sh`) |
| **Phone alerts** | HA companion app, through a webhook automation | the same | the free [ntfy](https://ntfy.sh) app (or both) |
| **3D view** token | pasted once, kept in your HA profile | the same | pasted once per browser |

Same card, same features every way: the monitor serves it with a small stand-in for the bits it normally takes from
Home Assistant. Details in [Without Home Assistant](#without-home-assistant) and the
[add-on's documentation](https://github.com/jchisholm59/ha-addons/blob/main/ais-monitor/DOCS.md).

**The add-on in one click:** [![Add the repository to my Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fjchisholm59%2Fha-addons)
This adds the add-on repository to your Home Assistant (the first time, it asks for your Home Assistant's address);
then find **AIS Monitor** in the Add-on Store and **Install**.

## Classes
From the AIS ship type each vessel broadcasts, plus its name:

| Class | From |
|---|---|
| **Military** | type 35, or a navy prefix: HMCS / CFAV → RCN, USS / USNS → USN, HMS / RFA → RN, and other navies; the tag shows the navy |
| **Government** | search and rescue (51), law enforcement (55), and names like CCGS, USCGC, RCMP, POLICE, COAST GUARD |
| **Commercial** | passenger (cruise ship if 200 m or more, otherwise passenger / ferry), cargo, tanker, high-speed craft |
| **Service** | tug, towing, pilot vessel, dredging, diving, port tender, anti-pollution, medical |
| **Fishing** | fishing |
| **Private** | sailing and pleasure craft |
| **Other** | any other type |
| **Unknown** | no type received yet |

Flags come from the MMSI's country digits (316 Canada, 338/366–369 USA, 232–235 UK, 636 Liberia, 538 Marshall Islands,
351–357 Panama…).

**Coverage:** the feed is built from shore-based receivers (Open Waters pools AISHub, national feeds and volunteers), so busy coasts (Europe, North America, parts of Asia) are
well covered out to roughly 40–60 nm, and the open ocean mostly isn't. Apps that show ships mid-ocean add paid
satellite AIS.

**Patience:** ships send their name and type only every 6 minutes, and the feed is built from volunteer receivers,
so a newly seen vessel shows as "Waiting for details" for a while. The monitor remembers names and types for 30
days, so the picture fills in over the first hours and stays filled. Many small craft (class B transponders) never
send a type.

## Tides

![Tides tab at Halifax Harbour: 0.29 m just after the 5:00 PM low and rising toward the 10:51 PM high, today's 1.53 m range, sunrise and sunset, a waxing crescent moon with spring tides, and today's curve with its highs and lows](docs/tides.jpg)

A **Tides** tab with the tides at your locations, following the location picker: the height now with a level bar, rising
or falling, the next high and low, a 24-hour curve (touch to read it) with daylight shaded, the week's highs and lows,
the moon and spring or neap tides, in each place's local time. Sources, best first for each location:
- **Canada**: Canadian Hydrographic Service stations (free), including a gauge's observed level where there is one.
- **US**: NOAA tide prediction stations (free).
- **Anywhere else**: a tide model at the location: [WorldTides](https://www.worldtides.info) with `WORLDTIDES_KEY` set (paid,
  good near coasts), otherwise [Open-Meteo](https://open-meteo.com/en/docs/marine-weather-api) (free; a coarse global
  model, so only roughly right in bays and harbours). Where the model has nothing at the place itself (a town centre
  found by name, or up an inlet, e.g. Greenock on the Clyde), it uses the nearest water it covers within 15 km and
  the Tides tab says so ("model point 7 km W of here").

By default each location gets the nearest CHS or NOAA station within 40 km, else the model. The pencil edits the list:
search stations by name or code, places by name, or type `lat, lon`. The monitor fetches and caches all of this (CHS's
certificate is from Entrust, which browsers no longer trust, so the card can't call it directly).

## Port: calls, berths and schedule

![Port tab at Halifax Harbour: ships in port now at their berths and anchorages, arrivals and departures by hour, lines, ships, berths and ports busiest first, and the log of port calls](docs/port.png)

A **Port** tab that logs every port call at your home port and works out its numbers and its regular services, like
adsb-monitor's [Local Airport tab](https://github.com/jchisholm59/adsb-monitor#local-airport-traffic-and-schedule) does for
an airport. A call is a ship of 50 m or more (no tugs, pilots, fishing or pleasure craft) that comes into the port area
and stops: alongside a berth or at anchor, from its own AIS reports (speed under half a knot for 10 minutes, or at once
when it says it's moored or at anchor). Each stop is placed at the nearest berth, else an anchorage; moving between
them (anchorage to berth, shifting berths) is still the same call, which ends when the ship leaves the area. Logged for
each call, one JSON line in `data/port-<name>.jsonl`:
- the ship (name, MMSI, IMO, type, flag, length) and its **line / operator** where the name tells it (MSC, Maersk,
  CMA CGM, ZIM, Hapag-Lloyd, ACL, Oceanex, the car carriers and the cruise lines; bulk carriers and tankers stay "other"),
- **arrived** (first stopped), **alongside** (first at a berth), **departed** (left its last berth), with every stop,
  the **anchorage wait** before going alongside and the **time alongside**,
- the **port it came from** and the **next port**, cleaned up from the AIS destination text (`CA HAL`, `USNYC>CAHAL`,
  `HALIFAX NS`...) with the UN/LOCODE list: the destination it had before this one (the monitor keeps a ship's previous
  destination), and the one it sets when it leaves.

**Hour / Day / Month / Year** show the arrivals and departures per slot (tap a bar to zoom in, ‹ › for earlier and later),
the ships in port now, and tables busiest first: lines, ships, berths and anchorages (with the average stay), ports
from and to, and types, then the calls themselves. Filter by text (ship, IMO, line, port, berth, flag), line, berth or
type (cargo, tankers, cruise, ferries, navy, government); tap a row to filter by it.

![Port tab, Schedule: ships heading to Halifax by their AIS ETA, the liner services and ships that keep coming back, and the cruise calendar with CruiseMapper's published calls](docs/port-schedule.png)

**Schedule** works out the regular traffic from the last 26 weeks of the log:
- **Heading here**: every ship (anywhere, with `WORLDWIDE=true`) whose AIS destination is this port, by the ETA its crew
  typed in, with its distance and when it would get here at its current speed.
- **Liner services**: container lines run weekly loops with a different ship each week, so a service is a line's calls
  on the same weekday whatever the ship (or, line not known, between the same two ports): the usual arrival time, stay,
  berth, previous and next port, the ships seen on it, how many weeks it called and when it's next expected.
- **Ships that keep coming back** (ferries, ro-ro, coastal tankers, feeders): by ship, how often, on which days, at
  what time.
- **Cruise calls**: a calendar of the season from [CruiseMapper](https://www.cruisemapper.com)'s published port schedule
  (fetched once a day), each call ticked when AIS saw the ship in port, and AIS cruise calls the schedule doesn't have.

There's no free archive of past AIS positions (OpenSky's history makes the Local Airport tab start full; nothing like it
exists for ships), so the log builds up from the day the monitor starts logging: the services and the calendar fill in
over a few weeks. Coverage is the AIS feed's: in Halifax each ship's position comes through every few minutes, so times are
good to about 5–15 minutes; a call around a gap in coverage is marked ≈. Halifax's berths and anchorages are built in
(from OpenStreetMap's terminal quays); for another port set `HOME_PORT_*` (see [Configuration](#env-monitor)): without
berths, stops are listed as "at anchor" or by position.

## Harbour alerts
A vessel "enters a harbour" when it crosses into a circle (6 nm by default) around one of your locations, having been
seen outside it within the last 6 hours, so ships already in port when the monitor starts never alert. The alert
fires once its class is known: a warship by its navy prefix or type 35 (often from the name alone), a cruise ship by
type 60–69 and length ≥ 200 m (its details can arrive after it has crossed; it still alerts while inside). The same
vessel doesn't alert again for 12 h. Example:

> ⚓ **RCN warship entering Halifax Harbour**
> HMCS HALIFAX · Royal Canadian Navy · Canada
> 12.0 kn, 4.6 nm from Halifax Harbour

**Leaving** (switch: *…and when they leave*): the same ships crossing back out of the **departure circle**, after at
least 30 minutes inside it (ships already in port when the monitor starts count), and a little past its edge (a
quarter of the radius or half a mile, whichever is less) so one anchored on the edge doesn't flip-flop. The departure
circle is the harbour circle unless you give it its own radius on the Alerts tab. Make it smaller to hear about a
departure as the ship pulls away from its berth rather than once it's out of the harbour: e.g. a 6 nm harbour circle
for arrivals and a 1 nm departure circle when the berth is within a mile of your location. It uses the same notification tag, so on the phone it replaces the arrival notification if that's
still there. Example:

> 🛳️ **Cruise ship leaving Halifax Harbour**
> QUEEN MARY 2 · 345 m · Bermuda
> 18.2 kn, 6.6 nm from Halifax Harbour, destination USNYC

**Watched ships**: tap **Watch** (☆) on a ship's Vessel tab and that ship alerts whenever it arrives at or leaves a
watched harbour (harbour and departure circles as above), whatever its type and whether or not *…and when they
leave* is on: a ferry you like, a research vessel, a friend's yacht. Watched ships carry a ⭐ in the vessel list and are
listed on the Alerts tab, where a tap stops watching one. Example:

> ⭐ **OCEAN VICTORY entering Halifax Harbour**
> Passenger / ferry · 104 m · Portugal
> 9.8 kn, 5.9 nm from Halifax Harbour, destination UY MVD

**Photos**: both alerts carry a photo of the ship when one can be found, and the card shows it on the Vessel tab and
as a small framed picture in the Bridge and Follow views (tap to enlarge; the **Photo** button hides it). First choice
is the main image of the ship's [Wikidata](https://www.wikidata.org/) item (a hand-picked exterior shot), found by IMO
number, then MMSI; then the newest landscape photo in [Wikimedia Commons](https://commons.wikimedia.org/)' "IMO
<number>" category, which ship spotters fill for many merchant ships with no Wikidata photo; then a Wikidata item
found by name when it's described as a ship, frigate and so on. Each comes with its photographer and licence, shown
under it. Cruise ships, warships, coast guard ships, ferries and about half of the larger merchant ships have one;
small craft (no IMO number) rarely do. A photo can show the ship under an earlier name or livery. Lookups are cached
in `data/photos.json` (30 days; 7 when nothing was found). MarineTraffic and VesselFinder have more photos but no
free API, so the card links to them instead.

Alerts go to a Home Assistant webhook automation ([`ha-automation.yaml`](ha-automation.yaml)) and/or to ntfy (see
[Without Home Assistant](#without-home-assistant)). The HA automation sends
**persistent** notifications: they stay until you tap **Dismiss** (handled by [`alert-dismiss.yaml`](alert-dismiss.yaml));
**Open** goes to the Ships view. A plain copy goes to a Wear OS watch, since Android doesn't pass persistent
notifications on to the watch. Turn types on or off, set the circle and pick harbours in the
card's Alerts tab; there's a test button and the recent alerts.

**Email**: with `GMAIL_USER` and `GMAIL_PASSWORD` (a Gmail [app password](https://myaccount.google.com/apppasswords),
not your account password) in `.env`, alerts can also be emailed, to `GMAIL_RECIPIENT` (default: yourself). It's
off until you tap **Email** under *Send by* on the Alerts tab, separately for ship and tide alerts; the test button
uses every route that's set up. Any other mail server with TLS on connect works too (`SMTP_HOST`, `SMTP_PORT`).

## Tide alerts
Like the ship alerts, set on the Alerts tab: a notification a set time (5–360 minutes, 60 by default) before each
predicted **high** and/or **low** tide at the stations you pick from the Tides tab's list, sent by the routes you
choose. Each tide alerts once (remembered in the alert history, so a restart doesn't repeat it), and each station's
alert replaces its last one on the phone. Example:

> 🌊 High tide at Halifax Harbour in 48 min
> High tide 1.61 m (5.3 ft) at 18:48
> CHS, above chart datum (about the lowest tides)

Times are the station's local time. The monitor checks once a minute, from the same cached predictions as the Tides tab.

## Requirements
- A free **Open Waters** token: [openwaters.io/ais/token](https://openwaters.io/ais/token/) (one click, no account;
  you accept their contributor agreement). A personal token allows 2 streams at 50 messages/s and 400 square degrees
  of area, so run one monitor per token.
- **Home Assistant** for the card, **or** nothing: the monitor serves the dashboard itself and can send alerts through
  ntfy (see [Without Home Assistant](#without-home-assistant)).
- Optional, for **Listen**: a [Pi-SDR](https://github.com/jchisholm59/Pi-SDR) receiver (an SDRplay RSPduo on a
  Raspberry Pi, with a marine VHF antenna) on your network.
- For the monitor: **Node.js 22+** (for its built-in WebSocket) on any always-on machine, kept running with pm2 or
  systemd.

## Install

### 1. The monitor
**Quick:** clone it and run the installer. It checks Node.js 22+, installs pm2 if needed, asks for the main settings
(Open Waters token, your locations, ntfy and/or HA webhook), writes them to `.env`, and starts the monitor under pm2 so it survives reboots:
```bash
git clone https://github.com/jchisholm59/ais-monitor.git
cd ais-monitor && ./install.sh
```
Run it as yourself, not with `sudo`: it asks for your password only if installing pm2 needs it (a distribution's
Node.js keeps global npm packages in a root-owned folder). Addresses can be typed with or without `http://`.
Run `./install.sh` again any time to change those settings. **On HA OS**, use the add-on instead (see
[Three ways to use it](#three-ways-to-use-it)).

**Updating** an installed copy: don't clone again (git refuses, since the folder exists) and don't delete it
(that throws away your settings and `data/`). Pull the new version in place and restart:
```bash
cd ais-monitor && git pull && ./install.sh --yes
```
`.env` and `data/` aren't in git, so they're kept; `--yes` reuses your settings without asking. (By hand:
`git pull && pm2 restart ais-monitor`.) If `git pull` complains about local changes, you edited a tracked file:
`git stash`, pull, then `git stash pop`.

**By hand**, if you prefer:
```bash
git clone https://github.com/jchisholm59/ais-monitor.git
cd ais-monitor
cp .env.example .env
nano .env                         # AISSTREAM_KEY, LOCATIONS
chmod 600 .env
pm2 start ecosystem.config.js && pm2 save
curl http://localhost:7110/api/status
```

### 2. The card
**With HACS:** HACS → ⋮ → Custom repositories → add `https://github.com/jchisholm59/ais-monitor`, type *Dashboard*,
then download **Ships Card (AIS)**.

**By hand:** copy everything in `dist/` (the cards, the ship models and the `cesium/` folder) to `/config/www/` and add
`/local/ships-card.js` as a *JavaScript module* resource (Settings → Dashboards → ⋮ → Resources). `ships-bridge.js`
and CesiumJS are loaded by the card when its Bridge tab opens; they aren't resources of their own.

**Then** add a view (a *Panel* view gives the map the whole screen) with:
   ```yaml
   type: custom:ships-card
   monitor:
     - http://192.168.1.20:7110      # ais-monitor on your LAN
     - http://100.64.0.10:7110       # optional: over Tailscale/VPN, for away from home
   ```

## Without Home Assistant

![The Ships dashboard served by ais-monitor on its own, in a browser with no Home Assistant: Halifax Harbour live, with the Dartmouth ferry, harbour tours, cruise ships alongside and the Halifax Explosion marker, dark theme](docs/standalone.jpg)

The monitor serves the whole dashboard on its own port: open **`http://<monitor>:7110/`** in any browser. It's the same
card, with the few things it normally takes from Home Assistant provided by a small page in `web/` (a card frame, the
Material Design icons it uses, light and dark colours that follow your system setting). Everything works the same: map,
vessels, vessel details, the **Bridge** view (the Cesium token is kept in that browser, or set `CESIUM_TOKEN`), wrecks and alerts. On a phone,
use your browser's **Add to Home screen**: it opens full screen like an app.

- **Card options**: put any of them in the monitor's `data/card.json`, e.g. `{"title": "Harbour", "n": 30}`. The page
  points the card at the monitor itself, so `monitor` isn't needed.
- **Phone alerts with [ntfy](https://ntfy.sh)** instead of (or as well as) Home Assistant: install the ntfy app,
  subscribe to a topic with a long random name (anyone who knows it can read it), and set
  `NTFY_URL=https://ntfy.sh/<your-topic>` in the monitor's `.env` (or your own ntfy server's URL, with `NTFY_TOKEN` if
  it needs one). Arrivals and departures come with their title, priority, a tag icon and the ship's photo;
  `DASHBOARD_URL=http://<monitor>:7110/` makes tapping one open the dashboard. Test it from the Alerts tab.
- The JSON list of endpoints, formerly at `/`, is at `/api`.

### Sharing it with guests

To let other people look at your dashboard without being able to change anything, set a password in the monitor's
`.env`:

```
ADMIN_PASSWORD=pick-a-long-one
CESIUM_TOKEN=your-cesium-ion-token   # optional: lets guests use the Bridge view without a token of their own
```

Guests then see everything except the Alerts tab, which shows **Viewing as a guest** and a sign-in box. Signing in with
the password unlocks it: alert settings, editing the saved locations and test alerts. The browser (or, in the Home Assistant card, your HA
profile) remembers you until you **Sign out**, and changing the password signs everyone out. The monitor enforces it,
not just the page: without the sign-in token, every change request is refused, and five wrong passwords lock that
address out for 15 minutes. With no `ADMIN_PASSWORD`, nothing changes: no sign-in, everything open, as before.

- `CESIUM_TOKEN` is handed to every visitor, so create one with only `assets:read`, and add your shared address to its
  Allowed URLs if you restrict them. Guest use counts against your Cesium ion quota.
- To put it on the internet, use a tunnel (Cloudflare Tunnel, Tailscale Funnel) rather than opening a port on your
  router. Don't rely on "only trust my LAN" instead of a password: through a tunnel, every visitor arrives from your LAN.

## Configuration

### `.env` (monitor)
| Variable | Default | |
|---|---|---|
| `AIS_KEY` | none | Your Open Waters token (`ak1…`), from [openwaters.io/ais/token](https://openwaters.io/ais/token/) |
| `AIS_URL` | Open Waters | The feed's websocket, any service speaking aisstream.io's format. Default `wss://ais.openwaters.io/v0/stream` |
| `AISSTREAM_KEY` | none | Older setups: an aisstream.io key, used with aisstream.io until it shuts down on 31 December 2026 (when there's no `AIS_KEY`) |
| `LOCATIONS` | none | `Name:lat,lon;Name:lat,lon`. The starting places the card can list the closest vessels to; the first is the default. Once edited in the card they're kept in `locations.json` in `DATA_DIR` (default `./data`; the HA add-on's storage) |
| `LOCATION_RADIUS_NM` | `40` | AIS is received for a box this size around each location |
| `AREA_LAT`, `AREA_LON`, `AREA_RADIUS_NM` | none, `100` | Optional wider area to receive as well |
| `WORLDWIDE` | `false` | `true`: receive every vessel the feed has (about 100–150 messages/s, ~6.5 GB/day download, ~100–200 MB RAM). Otherwise only the boxes around your locations. Needs a key without an area limit: an Open Waters personal token is refused the world box, and the monitor then uses your locations' boxes |
| `CLOSEST` | `50` | Default number of closest vessels |
| `HA_WEBHOOK` | none | HA webhook URL for phone alerts |
| `NTFY_URL` | none | ntfy topic URL for phone alerts without HA, e.g. `https://ntfy.sh/<long-random-topic>`. With neither this nor `HA_WEBHOOK`, alerts are only logged |
| `NTFY_TOKEN` | none | Only for a protected ntfy server or topic |
| `DASHBOARD_URL` | none | Opened when you tap an ntfy alert, e.g. `http://192.168.1.20:7110/` (and linked in emails) |
| `GMAIL_USER`, `GMAIL_PASSWORD` | none | Email alerts through Gmail: your address and an app password. Chosen per alert type on the Alerts tab |
| `GMAIL_RECIPIENT` | `GMAIL_USER` | Who gets the emails (comma-separated) |
| `GMAIL_SENDER_NAME` | `ais-monitor` | The From name |
| `SMTP_HOST`, `SMTP_PORT` | `smtp.gmail.com`, `465` | Another mail server (TLS on connect) |
| `ALERT_RADIUS_NM` | `6` | Starting harbour circle for alerts; then set in the card |
| `ADMIN_PASSWORD` | none | Guests can look but not change anything; sign in on the Alerts tab (see [Sharing it with guests](#sharing-it-with-guests)) |
| `SDR_URL`, `SDR_CHANNELS` | none | The Listen panel (marine VHF, a [Pi-SDR](https://github.com/jchisholm59/Pi-SDR) receiver) for the dashboard and the add-on, without writing the card's `sdr` option: the receiver's address, and channels as `Name:MHz;...` with `:noscan` to leave one out of Scan, e.g. `Ch 16:156.8;Ch 12:156.6;WX 21B:161.65:noscan`. Blank: Ch 16, 13, 12 and 14. A card `sdr` option (or the add-on's `card_options`) wins. The browser plays the audio straight from the receiver, so it must be able to reach it (e.g. over Tailscale away from home) |
| `CESIUM_TOKEN` | none | Cesium ion token for the Bridge tab, for everyone using the dashboard (and guests) |
| `ADMIN_TRUSTED_IPS` | none | Addresses always treated as signed in (the HA add-on sets Home Assistant's ingress proxy) |
| `TZ` | the system's | The port's time zone, e.g. `America/Halifax`: the Port tab's days and hours are local to the monitor |
| `HOME_PORT_NAME`, `HOME_PORT_LAT`, `HOME_PORT_LON` | the first of `LOCATIONS` | The Port tab's port (each port keeps its own log). `HOME_PORT=off` turns the log off |
| `HOME_PORT_RADIUS_NM` | `6` (Halifax `9`) | The port area: a ship that stops inside it is calling, and its call ends when it leaves |
| `HOME_PORT_BERTHS`, `HOME_PORT_ANCHORAGES` | Halifax's built in | `Name:lat,lon,metres;...`: a circle around each terminal or anchorage. A stop is placed at the nearest berth whose circle it's in, else an anchorage |
| `HOME_PORT_CODES` | Halifax `CAHAL,CAHFX` | UN/LOCODEs that mean this port in AIS destinations (besides the port's name and any port within its area) |
| `HOME_PORT_MIN_LENGTH` | `50` | Smallest ship logged, m |
| `HOME_PORT_CRUISEMAPPER` | Halifax `97`, else looked up by name | CruiseMapper's port number for the cruise calendar (the number in its port page's address), or `off` |
| `PORT` | `7110` | |

### Card options
| Option | Default | |
|---|---|---|
| `monitor` | (required) | ais-monitor URLs, tried in order |
| `title` | `Ships` | |
| `n` | `50` | How many closest vessels |
| `rings` | `[1, 2, 5, 10, 25]` | Range rings around the location, nm |
| `refresh` | `10` | Seconds between updates |
| `map_height` | fills the screen | px |
| `cesium_token` | none | Cesium ion token for the Bridge tab. Easier: paste it into the tab (saved to your HA profile). Create it with only `assets:read` and restrict its Allowed URLs to your HA addresses: anyone who can open the dashboard can read it |
| `ship_models` | `true` | Follow view: realistic 3D ship models (`dist/ship-*.glb`, see [CREDITS.md](CREDITS.md)); `false` draws simple ships in code instead, with nothing to download |
| `monitor_token` | none | With `ADMIN_PASSWORD` on the monitor: easier to sign in on the Alerts tab (saved to your HA profile) |
| `sdr` | none | Optional, and only for a [Pi-SDR](https://github.com/jchisholm59/Pi-SDR) receiver on your network: a **Listen** panel on the Map tab (and in the Bridge while it's open) that plays marine VHF. Without `sdr` it doesn't appear; other SDR software and internet streams aren't supported. E.g. `{url: http://192.168.1.30:8073, channels: [{name: Ch 16, freq: 156.8}, {name: Ch 12 Traffic, freq: 156.6, area: [44.45, -63.72, 44.73, -63.45]}, {name: WX 21B, freq: 161.65, scan: false}]}` (MHz, NFM). Each channel's button lights up while it's active (Pi-SDR watches them all at once, so they must fit in about 6.3 MHz); **Scan** follows whichever is talking (list order first), **Lock** or tapping a channel stays on it, **SQL** sets the squelch (and how strong a signal must be to light up). A channel's **⊘** takes it out of the scan (remembered in your browser; `scan: false` starts it out): a continuous weather broadcast would otherwise hold the scan forever. Not scanning, a channel with `area: [south, west, north, east]` is switched to when the vessel you follow in the Bridge sails into that box, and back when it leaves. Stop (or closing the page) tunes the receiver back. Plain-http receivers only work from an http dashboard. Needs Pi-SDR from 2026-10-21 (watch mode) |
| `markers` | `[]` | Your own landmarks on the map: a list like `- {name: Sable Island, lat: 43.93, lon: -59.91, sub: Graveyard of the Atlantic, note: ...}`. `false` also hides the shipwrecks |

The header's location list also has **Centre of the map…**, which lists the vessels closest to wherever the map is
centred (inside the areas the monitor receives).

## API
| | |
|---|---|
| `GET /api/status` | connection, message count, areas, locations, vessel counts |
| `GET /api/vessels?lat=&lon=&n=` | the `n` closest vessels to a point, with class, flag, distance and bearing |
| `GET /api/vessels?bbox=s,w,n,e&limit=` | vessels in a map view, thinned evenly when there are more than `limit` |
| `GET /api/search?q=` | vessels by name, MMSI, IMO or callsign |
| `GET / POST /api/locations` | the locations; POST `{op: "add" \| "remove" \| "default", name, lat, lon}` |
| `GET /api/vessel/<mmsi>?lat=&lon=` | one vessel, with its last 2 hours of track |
| `GET /api/photo/<mmsi>` | the ship's photo: `{url, full, page, file, date, credit, license}`, or `{url: null}` |
| `GET / PUT /api/settings` | alert settings |
| `GET /api/alerts` | last 100 alerts |
| `POST /api/test-alert` | send a test notification |
| `GET /api/port` | the home port, its berths and anchorages |
| `GET /api/port/stats?period=hour\|day\|month\|year&at=&op=&grp=&berth=&q=` | the Port tab's numbers for the period containing `at` (ms): arrivals and departures per slot, lines, ships, berths, ports and types busiest first, the calls, and the ships in port now. Filters: `op` a line (`-` none), `grp` cargo / tanker / cruise / passenger / navy / gov / other, `berth`, `q` text |
| `GET /api/port/schedule?days=182` | ships heading here, liner services, ships that keep coming back and the cruise calendar |
| `GET /api/auth`, `POST /api/login` | with `ADMIN_PASSWORD`: whether this request is signed in; `{password}` → `{token}`, sent as `Authorization: Bearer <token>` (needed for settings, alerts, test alerts and changing locations) |

## Notes
- Destinations and ETAs are typed in by the crew and are often stale or abbreviated (e.g. "CA HAL").
- Port names: [UN/LOCODE](https://unece.org/trade/uncefact/unlocode) (UNECE), via [datasets/un-locode](https://github.com/datasets/un-locode), downloaded every 90 days. Cruise schedule: [CruiseMapper](https://www.cruisemapper.com).
- Warships often switch AIS off or send little; many small boats have no AIS.
- Anyone who can reach the monitor's port can read the vessel list. Without `ADMIN_PASSWORD` they can also change the
  alert settings and locations: keep it on your LAN or VPN, or set one (see [Sharing it with guests](#sharing-it-with-guests)).
- Map: Esri World Gray Canvas and World Imagery (Esri, Maxar, Earthstar Geographics, HERE, Garmin, © OpenStreetMap contributors). AIS data: [Open Waters AIS](https://openwaters.io/ais/) (AISHub, volunteer receivers under ODbL, national feeds; see its [sources and credits](https://openwaters.io/ais/)); aisstream.io until 31 December 2026.

## License
MIT
