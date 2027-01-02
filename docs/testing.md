# Testing

| What | Command | Needs |
|---|---|---|
| Unit and integration tests | `npm test` | Node 22+ |
| Tutorial landing, on-demand help and Lava retry | `node scripts/check_practice.mjs [url]` | Local `npm start` and Edge, or set `BROWSER=chrome`. Set `CHECK_SETUP=1` to take the Play exit from the tutorial. |
| Lava soundtrack, retry, icon controls and radio lockout | `node scripts/check_lava_music.mjs [url]` | Local `npm start` and Edge or Chrome |
| FM hiss, simultaneous broadcasts while tuning and Lava lockout | `node scripts/check_fm.mjs [url]` | Local `npm start` and Edge or Chrome. Two synthetic stations replace live audio. |
| Three Stops and return to Lava | `node scripts/check_stops.mjs [url]` | Local `npm start` and Edge or Chrome |
| Wandering daily goals, online play, Passport and mode changes | `node scripts/check_daily.mjs [url]` | Local `npm start` and Edge or Chrome |
| Multiplayer room, end to end | `node scripts/check_live.mjs [wss://…/live]` | A running room (`npm start` by default) |
| Mobile smoothness | `npm run perf:mobile -- [url] [cpuSlowdown]` | `npm start`, Microsoft Edge or Chrome |

Set `CAPTURE=1` to save screenshots in the system temporary directory.

## `npm test`

This runs `node --test` over `test/`:

- `practice.test.mjs` checks daylight, reach, fuel and flight time against a real catalog and excludes unsuitable targets.
- `failure.test.mjs` checks the timer's target scan, launch progress, engine activity during a rock crossing and the fuel debrief.
- `radio.test.mjs` checks range, elevation, the horizon from low to geostationary orbit, antenna direction, station selection and frequency spacing. It also checks the tuning mix, dropout recovery and cancellation of both streams in Lava.
- `passport.test.mjs` and `countries.test.mjs` check identity across catalog refreshes, revisits, stamps, storage failures and approximate country boundaries.
- `daily.test.mjs` checks the four goals, UTC rollover, persistence, cross-tab progress, one-time completion and unavailable storage.

- `earth.test.mjs`: the sunlight air column against numerical integration, and Moon and planet positions against JPL Horizons.
- `orbits.test.mjs`: geostationary reach and starts, never being stranded, title-screen framing, lowering the resolution only where it helps, and Moon arrow turning on wide and narrow screens.
- `flight.test.mjs`: flies 18 hops between real satellites and checks the fuel, that you turn, leap and burn toward where you will meet the satellite you chose, and that how long that takes follows from how far it is and how it moves, that it gives way to your push by its share of the momentum, that the autopilot catches the rail with both hands and leaves you floating on the hook, that on the hook you never touch the deck nor hold still, that you can jump from adrift, that once you unhook you go where you push, keep going when you stop and can hook on again from any side, that you fly head first all the way, also while braking, that the engine's exhaust goes past both satellites and it is off 40 m out, that somebody who keeps the dot in the circle, a quarter of a second late, gets aboard for about the fuel planned, that the circle stays on the satellite, that outside it you fly where you point while you hold and that nothing burns otherwise, that you get aboard after locking on again, that the servers accept a crossing that long, that a jump you are not warned of gets you there, that with too little fuel everything goes dead and you drift on with your orbit's energy unchanged, SGP4 agreement, energy, clearance, that limbs recoil and conserve angular momentum, that the exhaust points away from the push, that you fly head first except to brake, and that no two hops turn alike; plus one hop far beyond the usual reach.
- `debris.test.mjs`: finds every close pass that a search every 10 s finds, at the right time and distance, and checks that a break-up makes as many pieces as the model says, evenly spread, which keep their energy and string out along the orbit.
- `presence.test.mjs`: starts `server.mjs` and checks shared rides, jumps, invalid callsigns and departures.

## Mobile smoothness: `scripts/mobile_perf.mjs`

The script drives the real game in a phone-sized browser and records frame times for each screen:

- 390×844 viewport, device pixel ratio 3, touch input and an Android user agent.
- The CPU slowed with DevTools throttling. The default is 4×, about a mid-range phone.
- Screens covered: the title (idle and dragging), ride view (idle, drag-to-look and mid-jump), map view (idle and drag-spin), and the tracker (idle and drag-spin).

For each screen it reports fps, median and 95th-percentile frame time, the worst frame, frames over 50 ms ("jank") and long tasks.

```sh
npm start                                   # in one shell
npm run perf:mobile                         # localhost:8000, 4× CPU slowdown, Edge
npm run perf:mobile -- http://localhost:8000/ 6
BROWSER=chrome npm run perf:mobile          # use Chrome instead of Edge
```

**Limits.** Only the CPU and the viewport are emulated. The GPU is the host's, so heavy shaders (the ray-traced globe, shadow maps) run much faster than on a phone. Treat the numbers as a best case for CPU-bound work, and confirm on a real device (Chrome remote debugging → Performance panel) before you call a phone smooth.

### Results, 2026-12-20

Host: GeForce GTX 1070. Canvas 780×1688 (DPR capped at 2). CPU 4× slower.

| Screen | Before fps | Before p95 ms | After fps | After p95 ms |
|---|---|---|---|---|
| Title (idle) | 14.4 | 90 | 31.8 | 49 |
| Title (drag) | 18.4 | 76 | 33.9 | 42 |
| Ride (idle) | 14.0 | 90 | 24.3 | 63 |
| Ride (drag look) | 11.4 | 132 | 26.5 | 56 |
| Ride (jumping) | 14.2 | 104 | 30.6 | 56 |
| Map (idle) | 37.0 | 42 | 64.8 | 28 |
| Map (drag spin) | 35.0 | 49 | 53.5 | 35 |
| Tracker (idle) | — | — | 132.7 | 14 |
| Tracker (drag spin) | — | — | 131.6 | 14 |

Unthrottled, every screen holds the display's refresh rate (144 Hz on the test machine).

What changed (see [architecture.md](architecture.md#performance-notes)):

1. **EVA meshes merged per material.** Draw calls fell from ~760 to ~150 per frame on the title screen and in ride view. A CPU profile had shown three.js's per-draw overhead as the top cost.
2. **Cached viewport size in label code**, in both the game and the tracker. Reading `innerWidth` after writing each label's style forced a layout per label per frame. Profiled, that was 600 ms out of a 4 s sample.

**Still open.**

- Ride view is the heaviest screen, at ~25–30 fps with 4× throttling. The remaining cost is spread across three.js render internals: the shadow pass, the colour pass and the light-probe capture every 250 ms.
- The GPU cost on real phones is unmeasured. If a device struggles, try lowering the pixel ratio cap (`setPixelRatio`, both pages) or the shadow map size in `eva.js` (`sun.shadow.mapSize`).
