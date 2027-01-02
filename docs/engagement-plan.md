# Satellite Jumper engagement playtest plan

Based on [David Norman’s post](https://x.com/1DavidNorman/status/2138325847056544116) and [his 50 game checks](https://davidnorman.dev/game-checks/). The numbers below identify the checks behind each experiment. The risks are hypotheses from reviewing the build's source. No player outcomes have been measured.

## First prototype — Three Stops

**Player goal** — “Hook onto three different satellites. How much fuel can you save?” Offer this as a dismissible challenge in low-orbit Wandering. Keep free flight, the map, Autopilot and untimed sightseeing available throughout.

1. **First catch** — Highlight the existing Easiest jump. Use the current drag, thrust and brake prompts. On docking, show “1 of 3 · 18% fuel used” beside the destination name. All example numbers here are illustrative.
2. **First decision** — Offer up to two real destinations. One is cheapest now. The other costs more but leaves more affordable onward jumps. Example labels might read “12% fuel · 1 exit” and “23% fuel · 4 exits”. Explain an exit as another new satellite within estimated arrival fuel. Keep all other targets selectable. Mark the trade-off with text and distinct shapes in both views.
3. **Final catch** — Show the three names on a short route trace and total fuel burned. Count fuel spent across flights, including corrections, before any refills. Waiting cannot erase a mistake. Compare against the player's previous attempt on the same scenario only. Offer “Fly again” and “Keep exploring”. Let the existing Lava invitation wait until the player dismisses the result.

**Why this might work** — The current helper minimizes immediate fuel cost. A second objective makes the player weigh the next two jumps. The third landing gives the trip an ending worth repeating. Checks 1, 3, 4, 7, 28 and 40.

**Prototype cheaply** — Before building live forecasts, use two repeatable test situations with the same controls. In one, the cheap jump leads to an expensive finish. In the other, the cheap jump wins. Ask what players would choose and why, then let them fly. If both situations produce identical choices, investigate whether players understood the forecast or simply valued an easy flight more.

**Live implementation if the test succeeds** — In [updateReach](../index.html#L702), keep the current candidate list and helper intact. Estimate onward choices only for a small shortlist, using predicted arrival time, remaining fuel and unvisited objects. Exclude the launch satellite. Label estimates, refresh on selection, and hide the comparison when the estimates are stale or no distinct alternative exists. Never invent a target. Allow refueling, revisits without credit, or abandoning the challenge. On rescue offer a fresh attempt. Benchmark the densest mobile scene before enabling forecasts by default. Checks 21, 24 and 30.

## Make losing useful in Floor Is Lava

Keep the [existing retry and Wandering fallback](../index.html#L1336). Capture the final decision before resetting the flight. Show one relevant fact and one next action. Checks 2, 31, 38 and 50.

| Outcome | Feedback to test |
| --- | --- |
| Timer expired while aiming | “Still aiming when the timer hit zero. Lock onto a ring earlier.” |
| No affordable target at expiry | Show the fuel gap to the cheapest in-range target if one existed. Record cases with no viable escape separately for balancing. |
| Rock impact | If thrust was active during danger, show when it overlapped the crossing. Otherwise show the impact and warning timing without blaming the player. |
| Fuel exhausted | Show the departure estimate and actual burn. Suggest a cheaper target if one existed. |

When a phone interruption hides the tab, test a safe resume in solo play. Keep the live sky moving and restart an interrupted timed attempt without recording a loss if the old situation cannot be reconstructed fairly.

## Shorten the path to flight

Use **Tutorial** beside **Play** for the guided jump. Start solo in daylight on a prechecked low-orbit pair, use the existing [in-flight hints](../index.html#L1075), and offer the normal location, callsign and suit setup after landing. Keep the video available through **How to play** during a game. Preserve the full setup path for players who want to begin near home. Checks 5, 9, 10 and 29.

## Decide what to ship

Run a formative test with ten first-time players split across touch and desktop. Give half the existing opening and half the practice opening. Observe silently. Then give everyone both route situations in alternating order and a Lava attempt. Let them stop whenever they want. Treat the following thresholds as prototype decisions, not statistical evidence.

| Question | Proposed decision |
| --- | --- |
| Can they fly unaided? | Keep the practice start if at least 4 of 5 dock within 60 seconds of seeing Play and it improves on the existing opening. Record load time separately. |
| Does the forecast change play? | Build live forecasts only if at least 6 of 10 change route for a reason they can explain. |
| Is another run appealing? | At least half of finishers voluntarily start another challenge within 30 seconds. Record continued exploration separately. |
| Can they learn from failure? | At least 80% of players who lose can identify the cause and describe their next move. Check whether they actually change it. |

Record input type, control mode, time to first catch, route choices, completion, retry and loss reason. Use anonymous observation notes without coordinates or callsigns. For reproducible tests pin the catalog, start time and starting satellite. Retest after changes at low and high frame rates. Checks 18, 24, 25, 27 and 32.

**Daily goals** — Track one optional goal across live Wandering flights each UTC day. Check that players can spot the goal and continue flying their own routes without a separate setup or results screen. Track next-day return separately from same-session retries.
