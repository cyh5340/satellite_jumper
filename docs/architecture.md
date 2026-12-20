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
| `earth.js` | `createSky(renderer, scene)`: the ray-traced globe shader, Milky Way and Yale bright stars, Moon and planets, Sun glare, live clouds and aurora, auto exposure (`meter`) and the image-based light probe (`capture`). Shared by both pages. |
| `eva.js` | `createEVA(renderer)`: the metre-scale EVA scene (astronaut, the deck you ride, the deck you jump to, instanced stand-ins for other satellites). Returns `render(...)`, called once per frame in ride view and on the title screen. |
| `presence.js` | `createPresence(state, render, sync)`: join, publish ride changes, reconnect with backoff. |
| `server.mjs` | Node HTTP server for an allow-list of site files, plus the `/live` room. |
| `worker.js`, `wrangler.jsonc` | The same room as a Cloudflare Durable Object; the folder is served as static assets (`.assetsignore` lists what is left out). |
| `scripts/update_data.py` | Downloads CelesTrak groups, drops stale element sets, writes `data/objects.csv`. Standard library only. |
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

The pixel ratio is capped at 2 on both pages.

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
