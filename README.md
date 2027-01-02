# Satellite Jumper

Two browser pages built on the same live orbit engine:

- **Satellite Jumper** (`/`) runs at 1× real time while you ride. Press **Play** and choose a mode: **Wandering**, with no clock, or **Floor Is Lava**. Enter a guest callsign and your location (filled in roughly from your connection by the Worker's `/where`, city level and never stored, or exactly with **Locate me**; it stays on your device), and for Wandering choose an orbit: low Earth orbit, where jumps reach 800 km, or the geostationary belt, whose satellites sit in slots 1,500–2,200 km apart, so jumps reach 4,000 km. **Floor Is Lava**, in low orbit only, gives you 15 seconds to launch from each satellite before a fictional blast of molten rock from Earth. On Autopilot the camera follows the breakup in slow motion unless reduced motion is enabled. Each satellite can be used once and carries less spare fuel with each jump. Your best score stays in your browser. After a loss, choose **Try again** to stay in Lava or **Keep wandering** to return to low orbit. After three jumps in low orbit Wandering asks if you want to try the lava, and from then on a tag at the left edge switches modes whenever you are at a satellite. Medium orbits are too sparse to hop between. You start on the satellite of that orbit nearest your location, and the map view marks your **Home**. There is no destination: ride as long as you like, tap green objects to jump, or use **Easiest jump** to take the one in reach that costs the least fuel; the HUD shows how far over the ground you are from home. Switch between ride and map views with **V**. On the night side of the orbit (about a third of each low orbit) the ride view goes dark, as it really does: tap **Lights** or press **L** for the helmet lamps. In vacuum nothing scatters their light, so there is no visible beam, only the patch they light. On the setup screen you can recolour the suit (real ones are white, to reflect sunlight) and hang string lights, Christmas-tree lights wound round the body or neon strips on the astronaut, which glow and light up the suit at night; only you see them, as other players are drawn as dots. A jump is a real crossing: `flight.js` simulates one to twenty minutes of flight, by how far it is and which way it moves, under Earth's gravity, with a guidance law that predicts where you would drift and thrusts to meet the satellite, a body that turns with real inertia and limbs that swing with the push, and the game plays it back as a 8–15 second time-lapse (real time near the satellites). The sky's clock moves on by the time each crossing took; leaving the game resets it. The view turns, banks and lags with the push unless your system asks for reduced motion. Only the engine's strength (up to about 9 g) is invented. Fuel is limited: a hop costs the speed change it needs, so satellites flying your way are cheap and crossing ones are not. The price covers the whole way, with a perfect pilot; going off course costs extra. An empty tank is empty: engine and jets go dead, and you keep your speed and your spin and drift on along an orbit of your own, for good, or into the atmosphere if that orbit dips that low. You can still catch a satellite you happen to drift into. **Call for rescue** puts you on the nearest satellite with a full tank, and your jumps start over. You may tap a satellite you do not have the fuel for: the game warns you, and a second tap goes anyway. If your tank is full and nothing is in reach, the cheapest satellite beyond it turns green instead, for the whole tank, so you are never stranded. The tank refills while you ride, in a minute on a working satellite and four times slower on junk. Only satellites you have the fuel for are green. The hops' speed is fictional.
- The **In real life** panel gives facts about the moment you are in, with the numbers worked out from your own orbit: your speed, sunrises a day, what your last hop would really have taken.
- Open the **online** list and select a player to center the globe on them. Everyone connected to the same server shares one room. Each jump of a run makes your astronaut glow brighter, for you and for everyone else, beside you and on the map. Losing the run puts the glow out. Whoever has the most jumps wears a crown, and an arrow at the edge of the screen points to them. Callsigns are public, temporary and unverified. Other players see your jumps and current ride; since you start on the satellite nearest you, your first ride shows your rough region, to within a few hundred kilometres in low orbit.
- **Orbit Now** (`/tracker/`): a 3D globe with every active satellite where it is right now. Tap a dot to identify it and trace its orbit, filter by group, speed up time, or pick a location to get a sky chart and the next visible ISS passes.

Live site: the Worker's address, `https://satellite-jumper.<your-subdomain>.workers.dev` (see [Deploy](#deploy)).

## Playing online

**Play** joins the shared room automatically in Wandering and Floor Is Lava. The crew list shows **Joining…** while connecting. **1 online** means you are connected and have the room to yourself. If the connection drops, **Offline** appears while the game retries. You can keep flying.

Only the tutorial skips the shared room. Daily goals use your regular Wandering flight.

## Daily goals in Wandering

Choose **Play → Wandering** in low or high orbit. When docked, look for the gold **Daily** row. It tracks your successful jumps automatically. Follow the goal or explore freely. You can refuel, change destinations, and dismiss Three Stops without losing daily progress.

Everyone gets the same goal each UTC day. The goals rotate between visiting four different satellites, covering 1,200 km across jumps, making two jumps that each use at most 40% of a tank, and making two jumps of at least 250 km each. Distance is the gap between the two satellites at launch.

Progress stays in this browser across Wandering sessions and resets at midnight UTC. Finish a goal to earn the **Daily pilot** Passport stamp. Tutorial and Floor Is Lava landings still count toward your collection but do not advance the daily goal.

## Orbital passport

Open **Passport** from the title screen or while docked in Wandering. Docking adds an object to the collection across all modes, including the tutorial. Search by name or NORAD catalog number, filter by satellite family and revisit objects to increase their landing counts. Eight stamps reward discoveries including high orbits, shadow landings and close passes by debris.

The **Places** tab records the country or territory underneath the satellite at docking. Coastlines are approximate. Ocean crossings and some small islands have no label. The collection stores place names without coordinates and starts with your first landing after the feature is installed. Clearing site data removes your passport and daily records. If storage is blocked, both last for the current page session.

## Tutorial

Choose **Tutorial** on the title screen to fly a guided jump immediately. The game finds a sunlit pair of nearby satellites and checks the flight before you take off. Drag the dot into the ring or tap **Line up**. Hold the thrust button or Space to accelerate and brake. The tutorial uses ride view and shows hints even if you normally use the map or Autopilot.

Docking completes the tutorial and adds the satellite to your Passport. Choose **Play** to set up a game or **Main menu** to return to the title screen. The tutorial skips location lookup and multiplayer. Three Stops starts at zero when you begin low-orbit Wandering.

After your first landing, **Tutorial** moves beside **About & Credits**. Flight hints turn off automatically unless you chose to keep them on. The game recognizes returning players using the Passport or a previous Lava score in this browser. Choose **Show flight hints** in setup or **How to play** while docked to change your preference. Replaying the tutorial always includes hints.

## Floor Is Lava music

The gold music note and moving bars show when the soundtrack is playing. Tap the note to mute just the music. This preference stays in the browser. The speaker icon or **M** mutes all audio. The song plays only during Floor Is Lava, including its retry screen. It stops immediately when you leave Lava or choose **Keep wandering**.

The radio icon is greyed out in Lava. Entering Lava stops live FM and its static. Returning to Wandering restores your previous radio setting. The arrow through the door leaves the game.

The game uses an edit of Tom Lehrer's [We Will All Go Together When We Go](https://www.tomlehrersongs.org/we-will-all-go-together-when-we-go/) from *The Remains of Tom Lehrer*, track 24. The edit starts at 2:00.68 and fades the closing applause. The piano and vocals play at the recorded speed.

## Live FM

In Wandering, tap the radio icon to listen to a live station. The game simulates how a ground antenna aimed toward the horizon sounds from orbit. A distant station can come in stronger than one directly below you. Weak signals fade into hiss. Tap the arrow beside the station to tune through static and catch fragments of both broadcasts. When both station names include a frequency, the dial shows the sweep in MHz.

## Learning from a missed jump

After a Lava loss, the game shows the score, the cause and one thing to try next. A timeout can show how close you were to locking on, how much fuel was missing, or whether an unused satellite was in range. Rock impacts use the engine output during the warning. Running dry compares the launch estimate with the fuel spent. Choose **Try again** for a fresh run or **Keep wandering** to explore with a full tank. In Wandering, calling for rescue gives the explanation as you resume. In the tutorial, you can retry a failed flight with another daylight launch.

## Three Stops

In low-orbit Wandering, dock at three new destinations using as little fuel as you can. The starting satellite and repeat visits earn no credit. Refueling restores your tank while the challenge keeps counting fuel spent, including corrections and revisits. A rescue starts a fresh attempt. Dismiss the challenge at any stop to explore freely.

After the guided first jump, **● Lowest cost** highlights the cheapest new target. **◆ More exits** appears when another of the four cheapest choices offers more unique onward targets. Exit counts estimate what you can reach immediately on arrival, before refueling. The real flight, moving satellites and your steering can change the result. On the last leg, **● Finish** marks the cheapest new destination. The regular Easiest jump button still includes revisits.

Landings show fuel used and either Autopilot or manual aiming accuracy. Steady starts at 80% on target and Precision at 95%. The three-stop report lists every leg. **Fly again** begins at the current satellite with your remaining fuel. **Keep exploring** returns to open-ended Wandering.

## How the data stays current

Nobody streams satellite positions. The US Space Force's 18th Space Defense Squadron tracks objects with radar and telescopes and publishes their orbits as element sets on Space-Track.org. CelesTrak republishes them, refreshed about every 2 hours, along with each satellite's status (active, dead, decayed).

1. Every 6 hours, a GitHub Action runs `scripts/update_data.py`. It downloads CelesTrak's active satellites, the four big debris clouds and the group lists used to label them, drops element sets too old to trust (14 days for low orbits, 60 for high ones), and writes `data/objects.csv`. Then `scripts/changes.mjs` compares it with the live site's previous copy and adds to `data/changes.json` (served at `/data/changes.json`, the last 28 runs): satellites whose new orbit puts them more than 20 km plus 10 km per day away from where the old one did, which usually means they fired their thrusters, and objects that dropped off the list, most of which have re-entered.
2. The Action deploys the site with that fresh file to Cloudflare Workers. The data is not committed, so the repo doesn't grow with every update. The copy of `data/objects.csv` in the repo is only a fallback snapshot.
3. In the browser, `lib/vendor.js` (three.js and satellite.js) turns those orbits into positions many times a second with the SGP4 model.

Two layers come straight to the browser, with nothing from your device sent along: the clouds, from Matt Eason's [Live Cloud Maps](https://clouds.matteason.co.uk/), rebuilt every 3 hours from EUMETSAT's infrared images, and the aurora, from NOAA SWPC's [OVATION forecast](https://www.swpc.noaa.gov/products/aurora-30-minute-forecast) for the next hour or so, refetched every 10 minutes while the page is open. Infrared shows how cold things are, so only the map's coldest values count as cloud: snowy winter land (Siberia, Canada, Tibet, Antarctica) still looks overcast, and warm low cloud, such as the decks off Peru and California, is missing. If the cloud map cannot load, the static one in `img/` is used. The Moon and planets are computed, not downloaded.

So newly launched satellites appear once they are cataloged, and ones that reenter or stop being tracked drop out at the next refresh. CelesTrak asks for one download per group per update cycle and for clients to stop at the first error; the script follows both.

## Deploy

The site and the multiplayer room run on Cloudflare Workers: `wrangler.jsonc` serves this folder as static assets (minus `.assetsignore`) and `worker.js` runs the room on `/live` in a Durable Object, which the free plan covers. The browser connects to `/live` on the same host, so nothing needs configuring.

`.github/workflows/deploy.yml` refreshes the orbit data and runs `wrangler deploy` on every push to `main`, every six hours and on demand. One-time setup:

1. In Cloudflare, create an API token from the **Edit Cloudflare Workers** template, and copy your account ID (Workers & Pages overview).
2. In GitHub, **Settings → Secrets and variables → Actions → New repository secret**: add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. If the repository is connected to Workers Builds in the Cloudflare dashboard, disconnect it, or each push deploys the committed data snapshot over the fresh one.
4. Run **Actions → Refresh orbits and deploy → Run workflow** once.

To check the room, run `node scripts/check_live.mjs wss://<worker>.workers.dev/live`; with no argument it checks the local server.

GitHub pauses scheduled workflows in public repositories after 60 days without any repository activity. If the data stops refreshing, re-enable the workflow from the Actions tab.

### Self-hosting with Node

Run one persistent Node.js process with `npm ci --omit=dev` and `npm start`. The server listens on `PORT` (default 8000). Serve it behind HTTPS with WebSocket upgrades enabled on `/live`. Presence is in memory. The server relays player-reported moves and does not verify scores or enforce jump physics. Schedule the Python refresh command below every six hours on that host; reload open tabs to pick up the new catalog. Players on different snapshots may see slightly different positions. A page hosted elsewhere can join a room on another host by setting `<meta name="multiplayer" content="wss://…/live">` in `index.html`. If the connection drops, play continues locally and the browser retries.

## Run it locally

To play alone there is nothing to install. Serve the folder with any static web server and open http://localhost:8000:

```sh
python -m http.server 8000                    # python on Windows
python scripts/update_data.py data/objects.csv   # optional: fresh data
```

The game then says **Offline**. To run the multiplayer room and tests, use Node.

```sh
npm ci
npm start                                      # game and room: open http://localhost:8000 in two browsers
npm test                                       # needs no running server
npm run perf:mobile                            # phone-emulated frame times, while npm start runs
```

More in [docs/testing.md](docs/testing.md) (tests, room check, mobile benchmark and its latest results) and [docs/architecture.md](docs/architecture.md) (how the pages, propagation, rendering and multiplayer room fit together).

The pages cannot be opened as files, because they load the data with `fetch`.

To rebuild the bundled libraries after changing versions in `package.json`:

```sh
npm install
npm run build:vendor
```

## Layout

| Path | What it is |
|---|---|
| `index.html` | The game |
| `passport.js`, `passport.css`, `countries.js` | Local discovery log, stamps and offline country lookup |
| `daily.js`, `daily.css` | Wandering daily goals, local progress and docked display |
| `server.mjs`, `presence.js` | HTTP and WebSocket server and browser presence client |
| `tracker/index.html` | The live tracker |
| `lib/vendor.js` | three.js r186 + satellite.js 7.2.0, built from `src/vendor.js` |
| `earth.js` | Shared Earth, atmosphere, stars and auto exposure for both pages |
| `eva.js` | Astronaut and satellite models for the ride view and title screen |
| `radio.js` | Live FM from the ground below, off until you press **Radio** |
| `lava-music.js`, `audio/lava.mp3` | Floor Is Lava soundtrack and music control |
| `facts.js` | The "In real life" facts |
| `worker.js`, `wrangler.jsonc` | The multiplayer room on Cloudflare Workers (Durable Object) |
| `img/` | Earth textures (seasonal day, city lights, clouds, relief and water), the Milky Way, and `jump.mp4`, the recorded jump that **How to play** shows |
| `data/bsc5.bin` | Yale Bright Star Catalogue, for the real night sky |
| `data/objects.csv` | Orbital elements, one object per row (fallback copy; replaced on each deploy) |
| `scripts/update_data.py` | Downloads and filters CelesTrak data (standard library only) |
| `scripts/check_live.mjs`, `scripts/mobile_perf.mjs` | Room check and mobile frame-time benchmark |
| `test/` | `npm test` suites |
| `docs/` | Architecture and testing notes |
| `.github/workflows/deploy.yml` | Scheduled data refresh and Cloudflare deploy |

## Space junk

In low Earth orbit the game works out, from the real orbits, which piece of junk comes closest to you or to a satellite you can jump to in the next three hours. The card at the top names it and counts down: jump there, **Skip to it**, and watch it go by in slow motion. Published orbits can be a kilometre or more out, so the distance is an estimate, and the piece is drawn far bigger than it is, or you would not see it.

**What if one hits?** is a simulation, and says so: an invented piece of 1 kg is sent at your satellite and you have 25 seconds to get away. The view turns to it, and its last 10 km are slowed down up to 1,000 times, as at some 14 km/s you would see nothing. The rest is worked out: NASA's standard breakup model gives the pieces, each then falls on its own orbit, and how close you were decides the chance that one finds you. Too close, and your jumps start over. **Skip one orbit** shows them strung out along the orbit in the map view. Nobody else sees it, and the satellite is whole again when you put it back.

## 3D scene

Point at the satellite with a drag, WASD or the arrow keys: its ring locks on, and you push off. Then press and hold anywhere on the view, or Space, to fly there, and again to brake. While you are locked on, the suit keeps your aim on the ring and works out how far to lead the satellite. You need not follow the ring: drag off it and hold, and you fly where you point; let go and you coast. Point back at the satellite and the suit finds a new way from there. You need not choose a satellite at all: hold any spot of the sky for a moment, on the hook or off it, and you leap and fly that way. The satellites you could still reach stay in view, arrows show the nearest three, and whichever you point at, tap or hold becomes the one you lock on to. Or switch on **Autopilot**, and it flies the next jump by itself. A hand on the screen shows a new player each move (**How to play** switches it off).

The green label tracks the satellite. The dotted line shows where it is heading, and the blue symbol shows your motion relative to the target. Watch **Closing** or **Separating** and the sideways speed under it. The range can grow even on a successful intercept. Near the rail, **Match velocity** (F) spends gas to brake relative to the satellite. Press again to resume. The hands catch automatically on contact, then a hook on the rail holds you by a short arm at your waist, and you float there until you jump. **Unhook** (H) lets go of it whenever you like: use the arrow keys, or a short press, to drift about on the small jets, and push the other way to stop; hold for longer and the main engine takes you away. **Hook on** flies you back to the rail. Your tank fills only while you are hooked on. **M** toggles synthesized in-suit audio.

Drag on the title screen to orbit the astronaut, scroll to zoom and double-click to reset. The title screen is the live Earth seen from 420 km: from first quarter to last quarter it is placed so the Moon hangs beside the astronaut's head, otherwise where it is 09:30 local time. The globe is ray-traced per pixel in `earth.js`: real sphere intersection, single Rayleigh, Mie and ozone scattering, sunglint, cloud shadows, terrain relief, city lights, airglow and the aurora, with auto exposure and hue-preserving tone mapping; city lights, airglow and stars only show once the exposure opens up, as in real photographs. Stars are the 9,000 brightest at their real positions and colours over NASA's Milky Way map. The Moon is drawn at its true size and phase, and the seven other planets are points at their real positions and brightness; stars and the Moon dim as they set behind the air. The Moon and the five planets you can see by eye are drawn as the eye sees them, not as a camera exposed for the sunlit Earth would (which shows the Moon near black and loses the planets), and labelled in the game and the tracker. In the game, when the Moon or Mars is out of view, an arrow at the edge of the screen points to it (and says when it is behind the Earth): click it to turn the view there. Ride view shows the orbital Earth from where the astronaut is, with a metre-scale astronaut and satellite drawn over it in `eva.js`, lit by the real Sun (eclipsed in Earth's shadow) and by a light probe of the Earth below. The satellites you can jump to are simple stand-in models, never drawn smaller than 3.4° across so they stay visible hundreds of kilometres away (real ones would be far below a pixel); space junk is drawn as torn, tumbling hull fragments, far bigger than most real ones, and as jagged rust-coloured dots from afar; in Earth's shadow they are dark, as real ones are. The detailed spacecraft is a shared fictional design. Solar arrays turn to face the Sun. Clouds are a layer 6 km up. Detail finer than the maps' 5-7 km texels, in clouds and on land, is invented noise. Other distant objects remain points.

## Credits

- Passport places use simplified [Natural Earth country outlines](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) in the [public domain](https://www.naturalearthdata.com/about/terms-of-use/).

- Live radio: the community directory [Radio Browser](https://www.radio-browser.info). Each station streams from its own server, which sees the listener's IP address. The programmes belong to the broadcasters.
- Orbital data: [CelesTrak](https://celestrak.org) (Dr. T.S. Kelso), from US Space Force data on [Space-Track.org](https://www.space-track.org).
- Earth imagery: NASA Earth Observatory [Blue Marble Next Generation](https://neo.gsfc.nasa.gov/archive/bluemarble/) (Reto Stöckli), Black Marble 2016 city lights and GEBCO relief, via NASA.
- Live clouds: [Live Cloud Maps](https://clouds.matteason.co.uk/) (Matt Eason, CC0). Contains modified EUMETSAT data.
- Fallback clouds: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0), based on NASA imagery.
- Aurora: NOAA Space Weather Prediction Center, OVATION model forecast (public domain).
- Moon and planets: JPL's [approximate planetary elements](https://ssd.jpl.nasa.gov/planets/approx_pos.html) (E. M. Standish) and the Astronomical Almanac's low-precision lunar series and magnitude formulas, checked against JPL Horizons in `test/earth.test.mjs`.
- Milky Way: NASA Scientific Visualization Studio [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851) (Ernie Wright; Gaia DR2: ESA/Gaia/DPAC).
- Stars: Yale Bright Star Catalogue (Hoffleit & Warren), [SAO/TDC binary](http://tdc-www.harvard.edu/catalogs/bsc5.html).
- Libraries: [three.js](https://threejs.org) (MIT) and [satellite.js](https://github.com/shashwatak/satellite-js) (MIT).
