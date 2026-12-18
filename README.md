# Satellite Jumper

Two browser pages built on the same live orbit engine:

- **The floor is lava: orbit edition** (`/`): Earth is lava. You stand on one of about 18,000 real satellites and pieces of space junk, it heats up under your feet, and you hop from one to the next to reach the ISS, Tiangong or Hubble in as few jumps as possible. Switch between a ride-along chase camera and a globe map at any time.
- **Orbit Now** (`/tracker/`): a 3D globe with every active satellite where it is right now. Tap a dot to identify it and trace its orbit, filter by group, speed up time, or pick a location to get a sky chart and the next visible ISS passes.

Live site (once Pages is switched on, see below): https://cyh5340.github.io/satellite_jumper/

## How the data stays current

Nobody streams satellite positions. The US Space Force's 18th Space Defense Squadron tracks objects with radar and telescopes and publishes their orbits as element sets on Space-Track.org. CelesTrak republishes them, refreshed about every 2 hours, along with each satellite's status (active, dead, decayed).

1. Every 6 hours, a GitHub Action runs `scripts/update_data.py`. It downloads CelesTrak's active satellites, the four big debris clouds and the group lists used to label them, drops element sets too old to trust (14 days for low orbits, 60 for high ones), and writes `data/objects.csv`.
2. The Action deploys the site with that fresh file to GitHub Pages. The data is not committed, so the repo doesn't grow with every update. The copy of `data/objects.csv` in the repo is only a fallback snapshot.
3. In the browser, `lib/vendor.js` (three.js and satellite.js) turns those orbits into positions many times a second with the SGP4 model.

So newly launched satellites appear once they are cataloged, and ones that reenter or stop being tracked drop out at the next refresh. CelesTrak asks for one download per group per update cycle and for clients to stop at the first error; the script follows both.

## One-time setup

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. Run the workflow once from the **Actions** tab (**Refresh orbits and deploy → Run workflow**), or push to `main`.

GitHub pauses scheduled workflows in public repositories after 60 days without any repository activity. If the data stops refreshing, re-enable the workflow from the Actions tab.

## Run it locally

```sh
python3 scripts/update_data.py data/objects.csv   # optional: fresh data
python3 -m http.server 8000                       # then open http://localhost:8000
```

The pages must be served over HTTP (not opened as files) because they load the data with `fetch`.

To rebuild the bundled libraries after changing versions in `package.json`:

```sh
npm install
npm run build:vendor
```

## Layout

| Path | What it is |
|---|---|
| `index.html` | The game |
| `tracker/index.html` | The live tracker |
| `lib/vendor.js` | three.js r186 + satellite.js 7.2.0, built from `src/vendor.js` |
| `img/` | Earth textures (day, night lights, ocean mask) |
| `data/objects.csv` | Orbital elements, one object per row (fallback copy; replaced on each deploy) |
| `scripts/update_data.py` | Downloads and filters CelesTrak data (standard library only) |
| `.github/workflows/pages.yml` | Scheduled refresh and Pages deploy |

## Not built yet

- Satellites as real objects with a character standing on them (take-off, landing and overheating animations). Right now every satellite is a glowing point and the player is a flat sprite.
- A daily challenge with the same starting satellite for everyone, so scores can be compared.

## Credits

- Orbital data: [CelesTrak](https://celestrak.org) (Dr. T.S. Kelso), from US Space Force data on [Space-Track.org](https://www.space-track.org).
- Earth imagery: NASA Blue Marble and Black Marble, via the example images of [three-globe](https://github.com/vasturiano/three-globe).
- Libraries: [three.js](https://threejs.org) (MIT) and [satellite.js](https://github.com/shashwatak/satellite-js) (MIT).
