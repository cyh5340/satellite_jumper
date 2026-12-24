# Architecture

Static pages plus one small WebSocket room. No build step for the pages themselves: `index.html`, `tracker/index.html`, `earth.js`, `eva.js` and `presence.js` are served as written; only `lib/vendor.js` is bundled (see [Vendor bundle](#vendor-bundle)).

```
CelesTrak ──(every 6 h, GitHub Action)──> scripts/update_data.py ──> data/objects.csv ──> Cloudflare Workers
                                                                                           │ fetch
Browser:  index.html / tracker/index.html ── lib/vendor.js (three.js, satellite.js SGP4)   ▼
          ├─ earth.js    globe, atmosphere, stars, Moon, planets, auto exposure, light probe
          ├─ eva.js      astronaut and satellite models (game ride view and title screen)
          └─ presence.js WebSocket client ──> /live room (worker.js on Cloudflare, or server.mjs on Node)
```

## Files

| File | Role |
|---|---|
| `index.html` | The game: CSS, HUD markup and one inline script (sections marked `// ---------- name ----------`: scene, time, satellites, data, game state, flow, where you are, views, input, labels, layout, loop, start). |
| `tracker/index.html` | Orbit Now, the live tracker. Same structure; adds picking, search, the "your sky" chart and the mobile bottom sheet. |
| `earth.js` | `createSky(renderer, scene)`: the ray-traced globe shader, Milky Way and Yale bright stars, Moon and planets, Sun glare, live clouds and aurora, auto exposure (`meter`) and the image-based light probe (`capture`). Shared by both pages. Also `createPost`, the game's camera effects. |
| `eva.js` | `createEVA(renderer)`: the metre-scale EVA scene (astronaut, the deck you ride, the deck you jump to, instanced stand-ins for other satellites). Returns `render(...)`, called once per frame in ride view and on the title screen. |
| `flight.js` | `simulateHop`: the physics of a jump. `hopCost`: the fuel it takes. Pure functions. |
| `facts.js` | `rideFacts`, `hopFact`: text for the "In real life" panel. |
| `presence.js` | `createPresence(state, render, sync)`: join, publish ride changes, reconnect with backoff. |
| `server.mjs` | Node HTTP server for an allow-list of site files, plus the `/live` room. |
| `worker.js`, `wrangler.jsonc` | The same room as a Cloudflare Durable Object; the folder is served as static assets (`.assetsignore` lists what is left out). |
| `scripts/update_data.py` | Downloads CelesTrak groups, drops stale element sets, writes `data/objects.csv`. Standard library only. |
| `scripts/changes.mjs` | At each refresh, records in `data/changes.json` which satellites moved off their old orbit, dropped off the list or are new, against the live site's previous snapshot. |
| `scripts/check_live.mjs` | End-to-end check of any room. |
| `scripts/mobile_perf.mjs` | Phone-emulation frame-time benchmark. See [testing.md](testing.md). |

## Orbit data

`data/objects.csv` has one object per row: `id` (NORAD catalog number), `name`, `cat` (label group), `epoch`, then the mean elements `n` (rev/day), `e`, `i`, `raan`, `argp`, `M`, `bstar`, `ndot`, `nddot` and an optional `bright`. The pages turn each row into a `satrec` with `json2satrec`.

Low-orbit element sets older than 14 days and high-orbit ones older than 60 days are dropped by the update script, because SGP4 drifts too far past those ages.

## Propagation

Running SGP4 on ~18,000 objects every frame would be too slow, so `propagateStep` in both pages does this:

1. **Near-circular orbits** (eccentricity ≤ 0.02, sorted first, indices below `ECC`) are re-propagated round-robin, a slice per frame, so that each one is refreshed about every 0.8 s. Each run stores the position `P0`, the orbit's spin axis `AX`, the angular rate `W` and the time `T0`.
2. Between runs, the **vertex shader** rotates `P0` about `AX` by `W·(t − T0)`, so the dots move smoothly on the GPU. `posAt` does the same on the CPU for game logic (reach, taps, labels).
3. **Eccentric orbits** (indices `ECC…N`) are few and are re-propagated every frame.
4. After a hidden tab or a time jump, `needFull` re-propagates everything once.

Only the changed ranges of the buffers are uploaded (`addUpdateRange`).

## Coordinates and units

- Orbital scene: Earth radii (`R` = 6371 km). TEME `(x, y, z)` maps to three.js `(x, z, −y)`, so +y is the north pole.
- The globe rotates by Greenwich sidereal time (`SAT.gstime`), and the Sun comes from `SAT.sunPos`.
- EVA scene (`eva.js`): metres, in the ride frame (x right, y away from Earth, z backward). Satellites far away are drawn nearer and smaller along the same line of sight (`far()`), never less than 0.06 rad across.

## Rendering a frame

`frame()` in `index.html`:

1. Advance propagation, the flight or the ride, then the reach set every 100 ms.
2. **Map view:** `sky.update` (exposure, Moon, planets), then one `renderer.render` of the orbital scene, which costs about 7 draw calls.
3. **Ride view and title screen:** `renderEVA` places its camera, then calls back to draw the orbital view behind from the same direction. Every 250 ms it re-captures the light probe (`sky.capture`: a 256² cube camera plus PMREM). It then draws the EVA scene over it with a 2048² PCF shadow map, about 150 draw calls per frame.
4. **HTML labels** (`updateLabels`) are positioned by projecting with a cached viewport size (`VW`, `VH`; see [Performance notes](#performance-notes)).
5. The HUD text refreshes every 100 ms.

In the game, steps 2 and 3 draw into a 16-bit buffer with 4× MSAA (`createPost` in `earth.js`), which then becomes the picture: motion blur (from how far each ground or sky pixel moved, worked out per pixel; whatever is within about 8 m of the camera stays sharp), bloom, lens ghosts of the Sun, tone mapping, vignette and grain. Things that must look the same by day and night (markers, neon, exhaust) go through `display()`, which undoes the exposure. Without `EXT_color_buffer_float` the scene is drawn straight to the screen. With reduced motion there is no blur, shake or widening view.

Time runs on the frames' own clock (`tick`), as `Date.now()`'s whole milliseconds judder at 200× time. Shaders are built with `compileAsync` before the first frame, so the page does not freeze; the title shows a progress line meanwhile.

The pixel ratio is capped at 2 on both pages; the game also draws at most 5 million pixels, and fewer if frames stay slower than 21 ms and it helps (`createPacer`).

## Jumps, forces and fuel

`simulateHop` (`flight.js`) runs once, during the crouch, and `playFlight` plays its samples back, all but the last metres (Arriving).

- **Orbits.** You and both satellites start from their SGP4 states and are integrated (Runge-Kutta 4) under point-mass gravity plus J2. After ten minutes the target is typically within 20 m of where SGP4 puts it.
- **Flight plan.** Burn, coast, turn round, brake, as a spacecraft does (`S.phase`). The engine first pushes straight at the satellite you chose, for `LEAP` of the closing speed. What is left to gain is mostly the difference between the two orbits, which can point anywhere (in low orbit typically 60° away from the target): the engine stops, you turn, and a second burn gains it (`S.swing`, "Matching its orbit"). Gaining both at once is a little cheaper, but then you set off in much the same direction wherever you tapped. That burn steers by the velocity to be gained: fall ahead with the engine off to the arrival time, see how far you would miss a point 2 m above the deck, and gain the speed that removes the miss. The engine is then off until braking, which uses ZEM/ZEV, the law of powered landings, and ends `ASIDE` metres away to one side of the satellite, not at it (see Exhaust). An earlier version thrust all the way across; that is cheaper on paper for a weak engine, but it spent most of the trip flying feet first against its own exhaust.
- **Exhaust.** Your exhaust pushes the satellites (`wash`: a jet in vacuum spreads as cos^10 of the angle off its axis, and a satellite counts as 20 m²). Lit 3 m from a deck, the engine would throw it off at up to 9 m/s. So you first drift clear on the small jets, until the engine would push it with less than `CLEAR` N even at the worst moment, and you brake for a point beside the target, from where its direction is across your path (`S.in`), so that the exhaust goes past it. The engine is off from there: you turn upright, facing it, and close in on small jets (phase 5, "Pulling alongside"), splayed by `CANT` so that they blow past on both sides. The engine then gives the one you leave some 0.1 m/s and the one you reach 0.03 m/s at most (`S.blown` adds the small jets). Left out: that the gas also turns a satellite, heats it and dirties its panels.
- **Crossing time.** `plan` takes `HOP_TIME`, or the first shorter or longer time whose path clears the atmosphere on the fuel you have. If there is none, `simulateHop` returns null and the jump is refused.
- **Two clocks.** The trip above is shown as a time-lapse; the body always moves at its true speed, so `fly` steers it through the trip in shown time. If it shared the trip's clock, every movement would be over between two frames. The cost: over a burn of a minute, only two seconds of the body's motion are shown.
- **Body.** `Body` is a trunk with 12 driven joints (shoulders, elbows, hips, knees) and no fixed point: one 15 × 15 mass matrix, with centrifugal and Coriolis terms, solved at every step. A limb that swings turns the trunk the other way. Angular momentum about the centre of mass is the state, and only outside torque changes it.
- **Engine.** Two swivelling nozzles behind the hips. Their push has to pass through the centre of mass, which every limb movement shifts, and it burns a few per cent unevenly. Unsteered, 3 g tumbles you in a third of a second.
- **Posture control.** From the attitude error comes the torque wanted. The nozzles give what they can, small jets (`JET`) the rest, and the limbs swing the other way to help. The muscles hold a posture that suits the moment: tucked to turn fast, opened out to stop, streaming under power, braced to brake. Turns are banked, and the long way round goes by way of upright.
- **Leaving.** Boots press on the deck through springs at heel and toe, and hold on like foot restraints until the push. During `LEAD` seconds the small jets turn you to face the satellite you chose (the soles skim round), you crouch and lean that way, then straighten your legs; the speed you leave at (about 1.6 m/s, some 40° off the vertical) comes from that.
- **Arriving.** Nothing holds you to a satellite, so you do not land on it. Braking ends `ASIDE` metres off (Exhaust), and the crossing `GATE` metres from the rail at `CLOSE` m/s, a metre or two off line. From there `arrive` flies the last metres as they are shown, 120 steps a second, since you may steer at any moment: you and the satellite fall under gravity (the tide between you included), and only the small jets change your drift. The hands reach for the grab rail (`RAIL`, a ring round the deck, so it is there from every side) and hold on once within 22 cm. The arms are springs with a limit to their strength: they take up the speed, the feet come under you, and you let go once you are over the middle and stand. Above some 2 m/s the grip is torn off (`numb`).
- **Steering.** `S.body.pilot` is what is held down: across, up, closer, brake (`byHand`, `NUDGE` m/s²). Brake pushes against your drift; nothing else slows you. Untouched, `autopilot` flies: out from under the satellite if you are there, up, then down a slope to the rail. It takes over again when you are 80 m off, holding Closer against the satellite and getting no closer for 3 s, out of fuel, idle for 12 s, or leave the page, so nobody is ever stranded. The jets' cold gas costs `GAS` times what the engine pays per m/s, so a clean approach is about 3% of a tank and a messy one 10% or more. In the view, the dashed ring is the rail to catch and the dot is where you will pass it if you do nothing (`showAim`).
- **Collisions.** `bounce`: your trunk, helmet, boots and hands against the satellite's body and wings, as boxes (`HULL`). They push back on both, so you tumble and it turns. The dish and the aerial are left out, and a piece of junk has the same boxes.
- **Satellites move too.** Every force of your boots and hands acts on the satellite the other way (`stand`, `rock`): it drifts off by its share of the momentum and turns about its centre, more easily about the axis of its wings. Simplified: they all have one mass (`CRAFT`) and shape, level themselves in seconds, and are back on their published orbits when you next look.
- **Other players.** Their jumps are flown on your side too, from the same two satellites but with a full tank, as their fuel is not sent. Only the crossing is sent, so the room's 11 s limit holds; during the last metres others see you beside the satellite, and on its deck once you publish that you ride it.
- **Playback.** Real time beside a satellite, some 300× between them, with some 2 s for the last 100 m; the crossing takes at most `SHOWN` s and what does not fit comes off the time-lapse. The last metres are in real time and take as long as you like (about 7 s on autopilot, standing up included; a whole jump left alone takes about 17 s). The body is worked out as it is shown (`S.body.to(t)`), so a jump starts without a pause. `skew` keeps the sky's clock ahead by the time skipped; rides are still published on the shared clock (`realNow`).
- **Camera.** It keeps the satellite you jump to on the side of the view where you tapped it, so you see yourself go that way, and turns only as far as that needs; one behind you is brought into view as you leap. It banks into turns and hangs on a loose spring, so the engine pulls you away from it. With reduced motion it does none of that.
- **Invented.** `ENGINE`, `JET`, `NUDGE`, `GAS`, the grab rail, muscle strength (`STIFF`) and the postures, constant mass (no propellant used up). **Left out:** drag, other bodies' gravity, the small difference between where the nozzles point at a given moment and the push the trip uses (within about 25° for most of a burn, and it averages out).
- **Fuel.** `hopCost` prices the burns without gravity; it is within about 5% of the simulated hop for 9 in 10. `TANK` and `REFUEL` are the values to tune. Fuel is not sent to the server.

## Multiplayer protocol

There is one room per server, at most 100 sockets, and messages are capped at 512 bytes and 10 per second.

1. On connect, the server sends `{id, now}`. The client uses `now` to sync its clock (`sync`).
2. The client sends its ride: `{name, from, to, start, end}`. Here `name` matches `[A-Za-z0-9_-]{1,16}`, and `from` and `to` are NORAD ids. Riding is `from === to`. A jump has `end > start`, lasts at most 11 s and starts within 30 s of server time.
3. On every change, the server broadcasts `{players: [{id, name, from, to, start, end}, …]}` to everyone.
4. Each browser propagates the shared NORAD ids itself, so positions are never sent.
5. The server closes invalid messages with 1007 or 1008, a full room with 1013, and silent joins (no valid ride within 15 s).

`server.mjs` and `worker.js` implement the same checks. **Change both together.** `test/presence.test.mjs` and `scripts/check_live.mjs` cover the protocol.

The server trusts the rides players report: scores and jump physics are not verified.

## Vendor bundle

`src/vendor.js` imports three.js, `OrbitControls`, `mergeGeometries` (BufferGeometryUtils) and the parts of satellite.js used here. It exposes them as `window.THREE`, `window.OrbitControls`, `window.mergeGeometries` and `window.SAT`. Rebuild it with `npm run build:vendor` after changing versions or imports, and commit `lib/vendor.js`.

## Performance notes

- **Draw calls in the EVA scene.** The astronaut and the satellites are built from about 370 small meshes, and each is drawn twice a frame (shadow pass and colour pass). At the end of `createEVA`, the parts that never move relative to each other are merged per material under each animated joint (`pilot`, `torso`, `head`, arms, legs, knees, `bus`). This cuts draw calls from ~760 to ~150 per frame. If you animate a new part, add it to `joints`, or it is merged into its parent and stops moving.
- **Layout thrash in labels.** Reading `innerWidth` or `innerHeight` right after writing a label's style forces a synchronous layout, once per label per frame. Per-frame code reads the cached `VW` and `VH`, which `layout()` updates on resize.
