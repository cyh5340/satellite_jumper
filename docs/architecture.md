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
| `flight.js` | `simulateHop`: the physics of a jump. `hopCost`: the fuel it takes. `findPasses`: close passes of junk. `shatter`, `scatter`: a satellite that breaks up. Pure functions. |
| `facts.js` | `rideFacts`, `hopFact`, `hitFact`: text for the "In real life" panel. |
| `presence.js` | `createPresence(state, render, sync)`: join, publish ride changes, reconnect with backoff. |
| `server.mjs` | Node HTTP server for an allow-list of site files, plus the `/live` room. |
| `worker.js`, `wrangler.jsonc` | The same room as a Cloudflare Durable Object; the folder is served as static assets (`.assetsignore` lists what is left out). |
| `scripts/update_data.py` | Downloads CelesTrak groups, drops stale element sets, writes `data/objects.csv`. Standard library only. |
| `scripts/changes.mjs` | At each refresh, records in `data/changes.json` which satellites moved off their old orbit, dropped off the list or are new, against the live site's previous snapshot. |
| `scripts/check_live.mjs` | End-to-end check of any room. |
| `scripts/mobile_perf.mjs` | Phone-emulation frame-time benchmark. See [testing.md](testing.md). |

## Orbit data

### Daily goals in Wandering

`daily.js` rotates the same four goals for all players by UTC calendar day. It uses wall time so time-lapse flight cannot move a player into tomorrow's challenge. In both orbits, `land()` credits only completed Wandering flights. It uses the destination's NORAD number, the actual fuel spent, and the separation at launch between the origin and the final destination. Refuelling, rescues, Three Stops and switching modes leave the day's progress intact.

`jumper.wandering.daily.v1` holds the UTC date, progress, and up to four NORAD numbers for the distinct destinations goal. The first completion awards the Daily pilot stamp through `logLanding()`. The normal multiplayer connection, live catalog and clock run throughout. There is no daily score submission or separate route.

The passport in `jumper.passport.v1` uses NORAD numbers across live catalog updates. `countries.js` looks up the geodetic subpoint locally at docking. Only the place name is collected. The shadow stamp uses the same sunlight calculation as the renderer.

### Live catalog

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

   The camera looks where the pilot aims. The suit in flight is the simulated body and nothing else: its attitude and every joint come from `Body` in `flight.js`, so the exhaust always leaves along the body that is being pushed. Damped springs in `eva.js` let the camera follow the thrust a little late. They run at display speed, independent of the orbital time multiplier. The lens opens to include the Earth’s limb when the sight permits. If the limb leaves the frame, the HUD shows altitude and local vertical.

   At contact, `flight.js` stores incoming relative velocity in `at.impact`, handholds in `at.grab` and individual contact times in `at.gripTime`. The second hand can brace after 0.16 s if it is within reach. The renderer transforms each handhold with the rocking deck and solves the shoulder and elbow angles in `gripPose`. The restraint takes the load progressively. Its extension and recovery also drive the visible tether and the camera pullback. These visual adjustments do not feed back into the orbital trajectory.

   `suit.js` uses Web Audio to filter noise into breathing, suit movement and engine vibration. Each grip and the latch trigger separate bursts of resonant vibration. The grip strength depends on approach speed and which hand caught first.

   `radio.js` plays live stations through the suit output when the player enables FM. Ten times a second, `radioLink` measures range and elevation from the station pin to the satellite on the WGS84 ellipsoid. Radio Browser lacks reliable tower patterns and powers, so each pin represents a 50 kW four-bay array tilted 1° down, with the same pattern in all compass directions. The vertical pattern approximates a terrestrial broadcast antenna (see [CEPT ECC Recommendation (12)03, table 5](https://docdb.cept.org/download/4396#page=35)). The model allows weak leakage at the nulls, attenuates the lowest 5° for terrain, and cuts reception below the horizon. It uses frequencies found in station names and assumes 98 MHz for path loss when the frequency is unknown.

   A scan searches out to the horizon, removes generic country and state pins and ranks audible signals by strength, preferring unheard stations. Up to four streams within 4 dB of one another compete to start. During tuning, each live feed has its own gain. Nearby frequencies overlap more. As reception weakens, the voice band narrows and filtered white noise rises. A brief dropout can recover for 1.5 seconds before another scan. Entering Lava cancels the scan, closes both feeds and silences static.
4. **HTML labels** (`updateLabels`) are positioned by projecting with a cached viewport size (`VW`, `VH`; see [Performance notes](#performance-notes)).
5. The HUD text refreshes every 100 ms.

In the game, steps 2 and 3 draw into a 16-bit buffer with 4× MSAA (`createPost` in `earth.js`), which then becomes the picture: motion blur (from how far each ground or sky pixel moved, worked out per pixel; whatever is within about 8 m of the camera stays sharp), bloom, lens ghosts of the Sun, tone mapping, vignette and grain. Things that must look the same by day and night (markers, neon, exhaust) go through `display()`, which undoes the exposure. Without `EXT_color_buffer_float` the scene is drawn straight to the screen. With reduced motion there is no blur, shake or widening view.

Time runs on the frames' own clock (`tick`), as `Date.now()`'s whole milliseconds judder at 200× time. Shaders are built with `compileAsync` before the first frame, so the page does not freeze; the title shows a progress line meanwhile.

The pixel ratio is capped at 2 on both pages; the game also draws at most 5 million pixels, and fewer if frames stay slower than 21 ms and it helps (`createPacer`).

## Jumps, forces and fuel

`simulateHop` (`flight.js`) flies the trip twice with the same code (`trip`, a generator that yields a sample at a time). First at once, with a perfect aim (`S.plan`): whether you get there, the fuel, the marks on the bar, how long to show it. Then live, while you watch: `S.body.to(t)` works out the body up to now and steps the trip along with it. Nothing of that second flight is known beforehand.

- **You point at the satellite, the nozzles push where the trip needs.** You leap toward the satellite you chose and speed up head first at it (`face`), or the way you aim. The burn itself must lead a satellite that crosses your path, typically by 30° and at times by more than 90° (`lead`), so until the coast both pairs of nozzles swivel to push that way, through the centre of mass. Before, the whole body turned that way, and seemed to jump somewhere else. Pointing wrong still turns the push as much (`swing`). The joints stiffen with the push, or 10 g from the side would fling the legs out across the path. From the coast on the engine pushes along the body (`S.nose`). It goes out more than about 40° off and lights again within 25° (`LIT`), and not while it would blow at the satellite you leave. Until then `S.wait` holds the time-lapse near real time, and the arrival moves back. The guidance always works from where you are, so any detour is flown out: `soonest` finds the next arrival the engine can make, also when you have come past the target.
- **Who flies.** Chosen before the jump (`byHand`, the button beside **Easiest jump**), for the whole of it: you aim, which is how it starts out, or the autopilot does everything. Nothing hands over in between.
- **Aiming.** One circle, one dot (`track`, state `S.C`). The circle is on the satellite, all the way; the dot is the way you aim, and the view goes where it goes. With the dot in the circle you are locked on: your aim turns with the satellite, and `trip` burns the way the plan needs, which is seldom straight at it, as you must also match its speed. Outside, `S.burn` (hold the view, or Space) pushes at `FREE` the way you point (`strayed`), and without it you coast. Lock on again and `plan` makes a new way from where you are, or, within 3 km, the braking guide takes you in. There too the engine burns only while you hold (`S.wait`). Leave the dot alone for 0.2 s (`C.rest`) and the suit brings it to the middle, from 24° off, or, while you hold, from within the circle. **Flying free** is the same trip without a chosen target: `roam` starts it (`simulateHop` with `loose`) the way you hold, `seek` looks 7 times a second for the reachable satellite nearest your aim, and `S.chase` puts it in place of the old one, from its real orbit at that moment. A press on a spot turns your aim there (`pilot.spot`). The easiest satellites come first in `cands`: they hardly move past you, so the burn is nearly straight at them.
- **The circle's size** (`circleAt`) is the angle you may be off, not decoration. It opens from 3.4° far away to 10° beside the satellite, as the same error in angle is fewer metres there. Keys and shake are measured in circles, so it is equally hard all the way.
- **The dotted line** (`S.path`) is where the target will be, as you see it, from now to the arrival, if nothing pushes you any more. It comes from the same integration as the flight, and shrinks to a point as you gain the speed that is needed.
- **Turning.** From the moment you leave the deck the small jets turn you head first to the satellite, or the way you aim. Out of fuel only your limbs can turn you.

- **Orbits.** You and both satellites start from their SGP4 states and are integrated (Runge-Kutta 4) under point-mass gravity plus J2. After ten minutes the target is typically within 20 m of where SGP4 puts it.
- **Flight plan.** One burn, coast, brake (`S.phase`). The burn gains, all at once, the speed that takes you to where the target will be: fall ahead with the engine off to the arrival time, see how far you would miss a point 2 m above the deck, and gain the speed that removes the miss. That is seldom straight at the satellite you see, as in low orbit most cross your path. An earlier version did push straight at it first and matched its orbit in a second burn; with one fixed crossing time that made every jump the same series of turns. The engine is then off until braking, which uses ZEM/ZEV, the law of powered landings, and ends `ASIDE` metres short of the satellite.
- **Exhaust.** Your exhaust pushes the satellites (`wash`: a jet in vacuum spreads as cos^10 of the angle off its axis, and a satellite counts as 20 m²). Lit 3 m from a deck, the engine would throw it off at up to 9 m/s, so it does not light while more than `CLEAR` newtons of it would hit the satellite you leave or reach. So you first drift clear on the small jets, up and a little toward the one you jump to, until the engine would push it with less than `CLEAR` N even at the worst moment, and from 600 to 250 m before the target the front nozzles splay outward to 45° (`splay`, `CANT`), so that you can come straight at it while the exhaust goes past on both sides. The Space Shuttle did so near space stations. It costs fuel: what they push sideways cancels out (`lost`). The engine is off `ASIDE` metres before the rail, and the small jets, splayed as well, do the rest (phase 5, "Pulling alongside"). The engine then gives the one you leave some 0.1 m/s and the one you reach 0.03 m/s at most (`S.blown` adds the small jets). Left out: that the gas also turns a satellite, heats it and dirties its panels.
- **Crossing time.** `timeFor` weighs fuel against time (`PACE`) for this distance and this relative velocity: one minute for a near satellite, ten for one 800 km away, twenty in the geostationary belt, and one coming your way is met about where it passes. `plan` tries times around that in real gravity and takes the best that clears the atmosphere, within the engine's strength and the fuel you have. If there is none, `simulateHop` returns null and the jump is refused.
- **Two clocks.** The trip above is shown as a time-lapse; the body always moves at its true speed, so `fly` steers it through the trip in shown time (`fly`). If it shared the trip's clock, every movement would be over between two frames. The cost: over a burn of a minute, only two seconds of the body's motion are shown.
- **Body.** `Body` is a trunk with 12 driven joints (shoulders, elbows, hips, knees) and no fixed point: one 15 × 15 mass matrix, with centrifugal and Coriolis terms, solved at every step. A limb that swings turns the trunk the other way. Angular momentum about the centre of mass is the state, and only outside torque changes it.
- **Engine.** Two pairs of swivelling nozzles (`NOZZLES`): one behind the hips that drives you on, and one at the shoulders that blows ahead and brakes, as NASA's jetpack, the MMU, had nozzles both ways. So you fly head first all the way and need not turn round to brake. An earlier version had only the hip pair and turned feet first, as a spacecraft does; on screen that looked like being pushed away from where you were going. Near the satellite, whichever pair needs less turning is used. Their push has to pass through the centre of mass, which every limb movement shifts, and it burns a few per cent unevenly. Unsteered, 3 g tumbles you in a third of a second.
- **Posture control.** From the attitude error comes the torque wanted. The nozzles give what they can, small jets (`JET`) the rest, and the limbs swing the other way to help, except for the last few degrees. The muscles hold a posture that suits the moment: tucked to turn fast, opened out to stop, streaming under power, braced to brake, with stiffer legs, as they would otherwise fold up past your head. Turns are banked, and the long way round goes by way of upright.
- **On the hook.** Nobody stands on a satellite. A hook on the grab rail holds you, by a short jointed arm to your waist (`pull`, after NASA's Body Restraint Tether): a soft spring and damper on your position and attitude, which does the opposite to the satellite. Between jumps `aboard` works out the same body as in flight, 120 steps a second, with your centre of mass some `HOVER` metres up and the boots clear of the deck. Your own small movements are slow waves; how you sway is what the arm makes of them. The title screen uses it too.
- **Leaving.** During `LEAD` seconds the arm pulls you down until the boots press on the deck, while the hook slides round the rail as you turn to face the satellite you jump to. You crouch and lean that way, unhook, then straighten your legs; the speed you leave at (1.3 to 2 m/s) comes from that. Adrift there is nothing to push off from, so the small jets only turn you and the engine does the rest.
- **Off the hook.** Unhook (H) opens the hook and you keep the little speed you have (`letGo`). `propel` (`index.html`) then turns what you hold into a push of `NUDGE` m/s² on the small jets, the way you look or sideways, and nothing else slows you down. **Hook on** gives it to the autopilot (`P.back`) until you push again. `toRail`, `glide` and `hang` are the same steps that `arrive` takes at the end of a jump. The gas comes out of the tank, which fills only while you are hooked on. Others still see you on the hook, as this is not sent.
- **Floor Is Lava.** The first countdown starts once a target is available. Each stop gives the player `STAY` seconds to launch and a limited amount of fuel. Unhooking does not pause the timer. After a loss, `startOver` prepares a fresh launch in Lava and pauses the countdown while `#modeDialog` is open. Retrying continues the same soundtrack. Choosing Wandering or dismissing the dialog starts a low-orbit run and immediately stops the music. `used` prevents return visits. `newRun` starts every run, also when the tag (`switchMode`) changes modes in place, which it cannot do in flight. During play, `sky.setMolten` switches both the globe and the reflection probe to the lava shader. The eruption is scripted locally. Autopilot stretches playback around impact in `runClock`, while `eva.js` separates the original meshes and animates short ballistic paths in the deck frame. The orbital solver and catalog are unchanged.
  - In `earth.js`, `createVolcanism` places vents near the visible horizon and rotates them with Earth. Each vent lasts 16 playback seconds. Three reusable volumes share a noise texture. The shader integrates light through hot material and cooler ash, clipping rays at the globe. The same timeline drives ground flares, suit lighting and nearby fragments in `eva.js`. Reduced motion pauses ambient eruptions.
  - Rocks passing the deck are scenery. In flight, `planCrossing` places two rocks across the planned departure burn. `advanceCrossing` moves them in the departure satellite's frame and sweeps their motion relative to the astronaut between frames. A manual pilot can coast until they pass, then hold Space, the thrust button or the sky to accelerate. A collision ends the run. Autopilot gets an earlier crossing window and cannot lose to these rocks. Leaving the mode clears active vents and their lighting.
- **Arriving.** Nothing holds you to a satellite, so you do not land on it. Braking ends `ASIDE` metres off (Exhaust), and the crossing `GATE` metres from the rail at `CLOSE` m/s, a metre or two off line. From there `arrive` flies the last metres as they are shown, 120 steps a second, as you are aiming: you and the satellite fall under gravity (the tide between you included), and only the small jets change your drift. The hands reach for the grab rail (`RAIL`, a ring round the deck, so it is there from every side) and hold on once within 22 cm. The arms are springs with a limit to their strength: they take up the speed, then the hook goes on (`CLIP`), its arm swings you upright over the deck, and you let go and float. Above some 2 m/s the grip is torn off (`numb`).
- **The way in.** `route` gives the speed to have: out from under the satellite if you are there, up, then down a slope to the rail. The autopilot flies it; if you aim, the circle is the rail and the jets follow this only while you are in it. Drift more than 200 m off and you are back in the crossing, with the engine. The jets' cold gas costs `GAS` times what the engine pays per m/s.
- **Collisions.** `bounce`: your trunk, helmet, boots and hands against the satellite's body and wings, as boxes (`HULL`). They push back on both, so you tumble and it turns. The dish and the aerial are left out, and a piece of junk has the same boxes.
- **Satellites move too.** Every force of your boots and hands acts on the satellite the other way (`stand`, `rock`): it drifts off by its share of the momentum and turns about its centre, more easily about the axis of its wings. Simplified: they all have one mass (`CRAFT`) and shape, level themselves in seconds, and are back on their published orbits when you next look.
- **Other players.** Their jumps are flown on your side too, from the same two satellites but with a full tank and a perfect aim, as neither their fuel nor their steering is sent. Only the crossing is sent, so it stays within the room's 20 s limit (`server.mjs`, `worker.js`); during the last metres others see you beside the satellite, and on its hook once you publish that you ride it.
- **Playback.** Real time beside a satellite, some 300× between them, with some 2 s for the last 100 m; with a perfect aim the crossing is shown in 8 to 15 s, by how long it really takes, and what does not fit comes off the time-lapse. If you aim it runs about half as fast, and in real time from where braking ends, stays near real time while you are off the circle, waits for you if you leave the page, and a whole jump takes some 25 to 40 s. The last metres are in real time. `skew` keeps the sky's clock ahead by the time skipped; rides are still published on the shared clock (`realNow`).
- **Camera.** If you aim, it looks where you aim, over your own head. On autopilot it keeps the satellite you jump to on the side of the view where you tapped it, so you see yourself go that way, and turns only as far as that needs; one behind you is brought into view as you leap. It banks into turns and hangs on a loose spring, so the engine pulls you away from it. Away from the satellites it also picks up about half of your turning (`swirl` in `eva.js`), so the Earth and the stars swing round as you tumble, and slowly rights itself. With reduced motion it does none of that.
- **Streaks.** Nothing out here shows that you move, so faint streaks do (`stream` in `eva.js`). They stand still beside the satellite you fly to: they pass you the way you really move relative to it and come to rest as you brake. A help to the eye, not physics: there is no such dust, and their speed grows with the logarithm of yours. None with reduced motion.
- **Invented.** `ENGINE`, `JET`, `GAS`, the shake and the circle's size, the grab rail, muscle strength (`STIFF`) and the postures, constant mass (no propellant used up). **Left out:** drag, other bodies' gravity, the speed the last gasp of the nozzles gives you.
- **Fuel.** `hopCost` prices the burns without gravity; `tripCost` adds what they cost in practice and the last metres (`APPROACH`), and decides which satellites are green. When you jump, the flight with a perfect aim gives the exact need (`S.need`), and `jumpTo` warns you if the tank will not do (`S.short`). The engine and the small jets share the tank. `TANK` and `REFUEL` are the values to tune. Fuel is not sent to the server.
- **Running dry.** When the last of it is used, `S.out` is set and nothing pushes you any more, on the way or beside a satellite: no engine, no jets, no autopilot. The trip goes on in phase 6 without an end, sped up to 60×; only your limbs can still turn you. Within `GATE` of the target the last metres take over, where your hands can still catch the rail, and past 80 m the trip goes on. `fate` looks three hours ahead for how low your orbit goes; under 100 km you are lost (`S.fell`). `rescue` ends it. Others see you beside the satellite you were headed for meanwhile. Getting from the rail to your feet still uses the jets with an empty tank.

## Space junk

- **Close passes are real.** `findPasses` steps through the next `LOOK` minutes of SGP4 states for the junk, your satellite and those within a tank of fuel, a minute at a time, takes pairs near each other to fly straight for those seconds, and works out the few that then come within `NEAR_KM` exactly. It is a generator run for 2 ms a frame (`search`), about a second of work in all, and starts again when you land elsewhere or a third of the time is over. `nextPass` picks the one to show. The element sets carry no error estimates, so the distance is only good to a kilometre or more.
- **The clock.** `runClock` changes `skew`: faster to skip ahead, slower as a piece goes by (it crosses the sky at 0.4 rad/s at most) and around a hit. In flight it holds back the time-lapse instead (`flight.slow`).
- **The hit is invented** (`callHit`): 1 kg on a circular orbit that crosses yours at a random angle, `COUNT` s from now. `shatter` follows NASA's standard breakup model (Johnson and others, 2001): how many pieces of what size, how much area for their mass, and how fast they leave. All of them are followed down to 10 cm (about 750), each on its own orbit under the same gravity as you (`scatter`); one that dips under 100 km burns up. Drag is left out.
- **The view.** It turns to a piece that is due (9 s before; to the one that hits, at once) and, in flight, back to the satellite as it is hit (`flight.back`), unless you look around yourself. With reduced motion it cuts to where the piece will be closest, and does not look back.
- **You.** The pieces over 1 cm, spread evenly over a sphere with you at its surface, against about 1 m² of you, give the chance that one hits you. Above `CLEAR_P` you are caught: the satellite is mended and the jumps go back to 0. Otherwise you fly on, and the chance is shown.
- **Yours alone.** Nothing of it is sent to the room.

## Multiplayer protocol

Wandering and Floor Is Lava call `presence.join()` automatically. The tutorial skips the room. The crew list shows the connection state until a roster arrives, then the number of connected players including the current pilot.

There is one room per server, at most 100 sockets, and messages are capped at 512 bytes and 10 per second.

1. On connect, the server sends `{id, now}`. The client uses `now` to sync its clock (`sync`).
2. The client sends its ride: `{name, from, to, start, end, jumps}`. Here `name` matches `[A-Za-z0-9_-]{1,16}`, `from` and `to` are NORAD ids, and `jumps` counts the jumps of this run, which sets how brightly others see you glow (0 if left out). Riding is `from === to`. A jump has `end > start`, lasts at most 11 s and starts within 30 s of server time.
3. On every change, the server broadcasts `{players: [{id, name, from, to, start, end, jumps}, …]}` to everyone.
4. Each browser propagates the shared NORAD ids itself, so positions are never sent.
5. The server closes invalid messages with 1007 or 1008, a full room with 1013, and silent joins (no valid ride within 15 s).

`server.mjs` and `worker.js` implement the same checks. **Change both together.** `test/presence.test.mjs` and `scripts/check_live.mjs` cover the protocol.

The server trusts the rides players report: scores and jump physics are not verified.

## Vendor bundle

`src/vendor.js` imports three.js, `OrbitControls`, `mergeGeometries` (BufferGeometryUtils) and the parts of satellite.js used here. It exposes them as `window.THREE`, `window.OrbitControls`, `window.mergeGeometries` and `window.SAT`. Rebuild it with `npm run build:vendor` after changing versions or imports, and commit `lib/vendor.js`.

## Performance notes

- **Draw calls in the EVA scene.** The astronaut and the satellites are built from about 370 small meshes, and each is drawn twice a frame (shadow pass and colour pass). At the end of `createEVA`, the parts that never move relative to each other are merged per material under each animated joint (`pilot`, `torso`, `head`, arms, legs, knees, `bus`). This cuts draw calls from ~760 to ~150 per frame. If you animate a new part, add it to `joints`, or it is merged into its parent and stops moving.
- **Layout thrash in labels.** Reading `innerWidth` or `innerHeight` right after writing a label's style forces a synchronous layout, once per label per frame. Per-frame code reads the cached `VW` and `VH`, which `layout()` updates on resize.
