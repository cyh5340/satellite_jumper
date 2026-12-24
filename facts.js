// What really happens: short facts for the panel beside the view, as [title, text]. Numbers that depend on where you
// are (speed, height, the hop just made) are worked out from the live orbit, not written down.
const nf = (x, d = 0) => x.toLocaleString(undefined, {maximumFractionDigits: d});
const span = s => s < 7200 ? `${nf(s / 60)} minutes` : s < 172800 ? `${nf(s / 3600)} hours` : `${nf(s / 86400, 1)} days`;

// h: {km: distance, s: how long the crossing took, shown: seconds it was played back in, rel: speed of one satellite
// relative to the other, km/s, g: strongest push, dv: speed changed in all, km/s, low: lowest height on the way, km}
function hopFact(h) {
  return ['This hop, for real', `${nf(h.km)} km in ${nf(h.s / 60, 1)} minutes, played back in ${nf(h.shown)} s. The other satellite was moving at ${nf(h.rel, 1)} km/s relative to you, so the jetpack had to change your speed by ${nf(h.dv, 1)} km/s in all, pushing at up to ${nf(h.g, 1)} g while gravity bent your path (lowest point: ${nf(h.low)} km up). The one invented part is an engine that strong: the backpack astronauts flew in 1984 could manage about 0.02 km/s.`];
}

function rideFacts(name, alt, speed, period, hop) { // km, km/s, s
  const low = alt < 2000, r = 6371 + alt, day = 86400 / period;
  const dark = 2 * Math.asin(6371 / r) / (2 * Math.PI) * period;
  const list = [
    ['Your speed', `${name} moves at ${nf(speed * 3600)} km/h, ${nf(speed, 2)} km every second, and circles the Earth in ${span(period)}. It needs no engine for that: nothing up here slows it down much.`],
    ['Weightless, not gravity-free', `At ${nf(alt)} km gravity is still ${nf(100 * (6371 / r) ** 2)}% of what it is on the ground. You float because you and the satellite are falling around the Earth together.`],
    low ? ['Sunrises', `You see about ${nf(day)} sunrises and ${nf(day)} sunsets a day from here. Each night lasts up to ${span(dark)}.`]
      : ['Parked over one spot', 'A satellite here takes one sidereal day, 23 h 56 min, to go round, exactly as long as the Earth takes to turn. That is why a TV dish never has to move.'],
    ['Hot and cold', 'With no air to even things out, a surface in full sunlight can pass 120 °C while one in shadow drops below −150 °C. A spacesuit is white to reflect the sunlight, and pumps water through tubes against the skin to carry body heat away.'],
    ['How far you can see', `From ${nf(alt)} km the horizon is ${nf(Math.sqrt(r * r - 6371 ** 2))} km away, yet you see only ${nf(50 * (1 - 6371 / r), 1)}% of the Earth's surface at once.`],
    ['Fuel buys speed, not distance', 'Once moving, you coast for free. Fuel goes into changing speed, and gravity sets the speed and direction of every orbit. So a far satellite flying alongside you is cheap to reach, and a near one crossing your path can be out of the question.'],
    ['Why you flip over', 'The engine pushes you toward your head, so you speed up head first with the exhaust behind you, then coast with it off. With no air there is nothing to slow you down, so before you arrive you swing your feet forward and fire the way you are going, aiming past the satellite. Your arms and legs swing with the push, and curled up you spin faster, like a skater.'],
    ['One push would do', 'With no air to slow you, one push with your legs, about 1.5 m/s, never wears off. It would only take five days to cover 700 km, and both orbits would bend your way long before that. The engine is there to do it in ten minutes, and it is off for most of the way.'],
    ['Nobody lands on a satellite', 'It floats as freely as you do and has no gravity to hold you. Push off and it drifts back and turns; bump into it and you both bounce apart. So you stop beside it, drift in slower than a walk, catch a rail with your hands and let your arms take up the speed, as astronauts do.'],
    ['Steering without brakes', 'Astronauts who flew NASA\'s jet backpack learned to use it as little as possible: every nudge lasts until you cancel it with another. In the last 20 m of a hop it is the same for you. Go slowly, line up early, and brake before you think you need to.'],
    ['Silence', 'There is no sound out here. In a real suit you would hear your own breathing, and the fans and pumps that keep you alive.'],
    ['Mind your exhaust', 'Gas pushes whatever it hits, and here nothing holds a satellite in place. So you drift clear before you light the engine, and brake beside the next one, not at it. The last 40 m are for small jets splayed outward, so that their gas goes past on both sides. The Space Shuttle did the same near space stations.'],
    ['Floating free', 'In 1984 Bruce McCandless flew a jet backpack about 100 m from the Space Shuttle with no tether. Very few people have done it since: today everyone stays clipped on.'],
    low ? ['Debris', 'Two objects in crossing low orbits meet at around 10 km/s. At that speed a 1 cm fragment can wreck a satellite, and the many too small to track cannot be dodged.']
      : ['Graveyard orbit', 'Satellites here are too far out to bring back down. At the end of their lives they are pushed about 300 km higher, out of the way, to stay there for good.'],
    low ? ['It will come down by itself', 'Even here there are traces of air. From 400 km a satellite left alone falls back within a year or two, from 600 km in decades, from 1,000 km in centuries.']
      : ['Radio delay', `A signal takes ${nf(alt / 299792.458, 2)} s to climb up here, so a phone call relayed by satellite has about half a second between question and answer.`],
    ['What is real here', 'Orbits, Sun, Moon, planets, stars, clouds and aurora are real or forecast from real data. Your hops are simulated under real gravity, with a jetpack far stronger than any that exists, and shown as a time-lapse: no one could jump between satellites like this.'],
  ];
  if (hop) list.splice(3, 0, hopFact(hop));
  return list;
}
