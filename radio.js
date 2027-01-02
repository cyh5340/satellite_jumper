// Live FM from the ground below. The directory and the pins come from
// radio-browser.info. Each stream plays straight from its broadcaster.

// The directory has no frequency field. Only show a dial reading if the
// station name supplies one. Whole MHz numbers need an FM or MHz marker.
function radioFrequency({name = ''}) {
  const labels = /\b(?:FM\s*)?(\d{2,3}(?:[.,]\d{1,2})?)(?!\d|[.,]\d)(?:\s*(?:FM|MHz)\b)?/gi;
  for (const [label, value] of name.matchAll(labels)) {
    if (!/[.,]|FM|MHz/i.test(label)) continue;
    const mhz = Number(value.replace(',', '.'));
    if (mhz >= 87.5 && mhz <= 108) return mhz;
  }
  return null;
}

// Representative four-bay vertical array, 0.82 wavelengths apart, aimed
// 1° below horizontal. Equal power around the tower, lobes and nulls above
// it. Allow a little leakage (-32 dB) even in the ideal pattern's nulls.
function radioAntennaDb(elevation) {
  const u = Math.PI * .82 * (Math.sin(elevation) + Math.sin(Math.PI / 180));
  const field = Math.cos(elevation) * Math.cos(u) * Math.cos(2 * u);
  return 10 * Math.log10(.00063 + .99937 * field * field);
}

// WGS84 look angle from the tower to the receiver, in Earth-fixed km.
function radioLink(station, ecf) {
  const rad = Math.PI / 180;
  const {elevation, rangeSat:km} = SAT.ecfToLookAngles({latitude:station.geo_lat * rad, longitude:station.geo_long * rad, height:0}, ecf);
  const mhz = radioFrequency(station), antennaDb = radioAntennaDb(elevation);
  const loss = 32.44 + 20 * Math.log10(km) + 20 * Math.log10(mhz ?? 98);
  // 50 kW peak, 2,000 K sky in 200 kHz. Buildings mask the lowest 5°.
  const horizon = Math.max(0, Math.min(1, elevation / (5 * rad)));
  const snr = 77 + antennaDb - loss + 112.6 + 20 * Math.log10(horizon);
  const hiss = Math.min(1, 10 ** ((10 - snr) / 25)); // FM breaks up around 10 dB
  return {km, elevation, mhz, antennaDb, snr, level:1 - hiss, hiss};
}

// Sweep between two live feeds. Adjacent channels bleed into one another
// more than distant channels. The receiver hisses most between carriers.
function radioMix(from, to, progress, now) {
  const span = from?.mhz && to?.mhz ? Math.min(1, Math.abs(from.mhz - to.mhz) / .6) : .8;
  const rolloff = 1.5 + 1.8 * span;
  const outgoing = (from?.level ?? 0) * (1 - progress) ** rolloff;
  const incoming = (to?.level ?? 0) * progress ** rolloff;
  const lost = 1 - Math.max(outgoing, incoming);
  const flutter = .5 + .3 * Math.sin(19 * now) + .2 * Math.sin(7.3 * now);
  const voice = .9 * (1 - .45 * lost * flutter);
  return {outgoing:outgoing * voice, incoming:incoming * voice,
    hiss:.012 + lost * (.16 + .08 * flutter), cutoff:4200 - 2600 * lost};
}
// How far along the ground you can see from there, km.
const radioHorizon = ecf => { const a = 6378.137; return a * Math.acos(Math.min(1, a / Math.hypot(ecf.x, ecf.y, ecf.z))); };

// Many entries are pinned to the middle of a country or a state, not to a
// town. Hundredths of a degree: Google's country centres (DSPL) and the
// US state and other regional centres that the directory itself repeats.
const radioFakePins = new Set('2342,5385 3394,6771 4115,2017 4007,4504 1223,-6906 -1120,1787 -7525,-7 -3842,-6362 4752,1455 -2527,13378 4014,4758 4392,1768 2368,9036 5050,447 1224,-156 4273,2549 -337,2992 931,232 454,11473 -1629,-6359 -1424,-5193 2503,-7740 2751,9043 -5442,341 -2233,2468 5371,2795 1719,-8850 5613,-10635 -404,2176 661,2094 -23,1583 4682,823 754,-555 -3568,-7154 737,1235 3586,10420 457,-7430 975,-8375 2152,-7778 1600,-2401 3513,3343 4982,1547 5117,1045 1183,4259 5626,950 1874,-7016 2803,166 -183,-7818 5860,2501 2682,3080 2422,-1289 1518,3978 4046,-375 915,4049 6192,2575 -1658,17941 -5180,-5952 743,15055 4623,221 -80,1161 5538,-344 4232,4336 393,-5313 795,-102 7171,-4260 1344,-1531 995,-970 165,1027 3907,2182 1578,-9023 1180,-1518 486,-5893 3135,3431 -5308,7350 1520,-8624 4510,1520 1897,-7229 4716,1950 -79,11392 5341,-824 3105,3485 2059,7896 3322,4368 3243,5369 6496,-1902 4187,1257 1811,-7730 3059,3624 3620,13825 -2,3791 4120,7477 1257,10499 -337,-16873 4034,12751 3591,12777 2931,4748 4802,6692 1986,10250 3385,3586 787,8077 643,-943 -2961,2823 5517,2388 5688,2460 2634,1723 3179,-709 4741,2837 4271,1937 -1877,4687 4161,2175 1757,-400 2191,9596 4686,10385 2101,-1094 -1325,3430 2363,-10255 421,10198 -1867,3553 -2296,1849 -2090,16562 1761,808 908,868 1287,-8521 5213,529 6047,847 2839,8412 -4090,17489 2151,5592 854,-8078 -919,-7502 -1768,-14941 -631,14396 1288,12177 3038,6935 5192,1915 1822,-6659 3940,-822 -2344,-5844 2535,5118 4594,2497 4402,2101 6152,10532 -194,2987 2389,4508 -965,16016 1286,3022 6013,1864 4615,1500 7755,2367 4867,1970 846,-1178 1450,-1445 515,4620 392,-5603 1379,-8890 3480,3900 -2652,3147 1545,1873 -4928,6935 862,82 1587,10099 3886,7128 -887,12573 3897,5956 3389,954 -2118,-17520 3896,3524 1069,-6122 2370,12096 -637,3489 4838,3117 137,3229 3709,-9571 -3252,-5577 4138,6459 642,-6659 1406,10828 -1538,16696 -1376,-17210 4260,2090 1555,4852 -3056,2294 -1313,2785 -1902,2915 3304,-8364 3612,-11968 3846,-9229 3117,-9187 4035,-8899 4427,-8962 3891,-7704 3906,-7680 3849,-8095 4405,-7271 2777,-8169 3497,-9237 4430,-9944 3386,-8094 3767,-8467 4039,-8276 3575,-8669 3105,-9756 4030,-7452 3563,-7981 3777,-7817 3557,-9693 3985,-8626 4569,-9390 4333,-8454 4015,-11186 3853,-9673 4201,-9321 3484,-10625 4753,-9978 4457,-12207 4059,-7721 3373,-11143 4160,-7276 3274,-8968 4345,-7156 4424,-11448 3906,-10531 4113,-9827 3281,-8679 4469,-6938 3831,-11706 4223,-7153 6137,-15240 4168,-7151 2109,-15750 3932,-7551 3781,-12129 5031,1192 3734,-485 4181,148 5314,-769 5125,-8532 3986,-303'.split(' '));
const radioStation = s => !s.hls && /^(MP3|AAC\+?|OGG)$/.test(s.codec) && /^https:/.test(s.url_resolved) &&
  (/\bFM\b/i.test(s.name) || radioFrequency(s) !== null) &&
  Number.isFinite(s.geo_lat) && Number.isFinite(s.geo_long) &&
  !radioFakePins.has(Math.round(s.geo_lat * 100) + ',' + Math.round(s.geo_long * 100));

// box: holds the on/off button, the caption and the button for the next station.
function createRadio(box, audio) {
  const API = 'https://all.api.radio-browser.info/json/';
  const [power, next] = box.querySelectorAll('button'), [title, place] = box.querySelectorAll('b, small');
  const powerTitle = power.title;
  const heard = new Set(), region = new Intl.DisplayNames(['en'], {type:'region'});
  let on = false, input, bandwidth, hiss, here = null, wasFlying = false;
  let current = null, previous = null, tuning = null, sweepStart = null, retry = 0;
  try { on = localStorage.getItem('jumper.radio') === 'on'; } catch {}
  const country = s => /^[A-Z]{2}$/.test(s.countrycode) ? region.of(s.countrycode) : 'Unknown place';
  const say = (a, b = '') => { if (title.textContent !== a) title.textContent = a; if (place.textContent !== b) place.textContent = b; };
  function label() {
    const active = on && !power.disabled;
    power.setAttribute('aria-pressed', String(active));
    box.classList.toggle('on', active);
  }
  // Lava owns the headphones. Keep the pilot's FM preference for Wandering.
  function setDisabled(disabled) {
    if (power.disabled === disabled) return;
    power.disabled = next.disabled = disabled;
    power.title = disabled ? 'Radio unavailable in Floor Is Lava' : powerTitle;
    if (disabled) {
      stop();
      here = null; wasFlying = false;
      say('');
    }
    label();
  }
  function connect({ctx, master, noise}) {
    const filter = (type, hz) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; return f; };
    const crackle = ctx.createBufferSource();
    input = filter('highpass', 250); bandwidth = filter('lowpass', 4200);
    input.connect(bandwidth).connect(master);
    hiss = ctx.createGain(); hiss.gain.value = 0;
    crackle.buffer = noise; crackle.loop = true;
    crackle.connect(filter('highpass', 700)).connect(filter('lowpass', 7600)).connect(hiss).connect(master); crackle.start();
  }
  // Edge 159 never starts an endless MP3 given as src, though it plays the
  // same bytes from a MediaSource. Other browsers take the address.
  const feeds = /Edg\//.test(navigator.userAgent) && window.MediaSource?.isTypeSupported('audio/mpeg');
  function feed(a, url) {
    const media = new MediaSource(), cut = a.cut = new AbortController();
    a.src = URL.createObjectURL(media);
    media.onsourceopen = async () => {
      URL.revokeObjectURL(a.src);
      try {
        const buffer = media.addSourceBuffer('audio/mpeg'), reader = (await fetch(url, {signal:cut.signal})).body.getReader();
        for (let r; !(r = await reader.read()).done;) {
          const added = new Promise(ok => { buffer.onupdateend = ok; });
          buffer.appendBuffer(r.value); await added;
        }
      } catch {}
      if (media.readyState === 'open' && !media.sourceBuffers[0]?.updating) media.endOfStream(); // fires 'ended' on a
    };
  }
  function drop(a) { // ends the connection, not only the sound
    if (a.cut) { a.cut.abort(); URL.revokeObjectURL(a.src); } // may precede sourceopen
    a.onerror = a.onended = null; a.pause(); a.removeAttribute('src'); a.load();
  }
  function silence(node) {
    const now = node.context.currentTime;
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(0, now);
  }
  function release(channel) {
    if (!channel) return;
    silence(channel.volume);
    channel.source.disconnect(); channel.volume.disconnect();
    drop(channel.el);
  }
  function stop() {
    tuning?.abort(); tuning = null;
    release(previous); release(current);
    current = previous = sweepStart = null;
    retry = 0;
    if (hiss) silence(hiss);
  }
  async function find(km, signal) {
    const at = SAT.eciToGeodetic(here, 0), deg = 180 / Math.PI; // Earth-fixed already, so no rotation
    const q = new URLSearchParams({geo_lat:at.latitude * deg, geo_long:at.longitude * deg, geo_distance:Math.round(km * 1000),
      is_https:true, hidebroken:true, order:'clickcount', reverse:true, limit:300});
    const res = await fetch(API + 'stations/search?' + q, {signal:AbortSignal.any([signal, AbortSignal.timeout(9000)])});
    if (!res.ok) throw new Error('Radio HTTP ' + res.status);
    return (await res.json()).filter(radioStation);
  }
  // Some streams never start, so several are tried at once, muted. The
  // first to play stays.
  async function first(list, signal) {
    const tries = list.map(s => {
      const a = new Audio();
      a.crossOrigin = 'anonymous'; // the helmet filter may only touch streams that allow it
      a.muted = true;
      if (feeds && s.codec === 'MP3') feed(a, s.url_resolved); else a.src = s.url_resolved;
      return {s, a};
    });
    const cancel = () => { for (const t of tries) drop(t.a); };
    signal.addEventListener('abort', cancel, {once:true});
    let timer, won = null;
    try {
      won = await Promise.race([Promise.any(tries.map(t => t.a.play().then(() => t))),
        new Promise((_, no) => { timer = setTimeout(no, 6000); })]);
    } catch {}
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    if (signal.aborted) return null;
    for (const t of tries) if (t !== won) drop(t.a);
    return won;
  }
  // Keep the old broadcast connected until the next one is playing. Race
  // only similarly strong signals so a fast, weak stream can't win by default.
  async function tune() {
    if (power.disabled || !here || !on || !input || !audio.tap() || document.hidden || tuning || sweepStart !== null) return;
    tuning = new AbortController();
    const {signal} = tuning;
    say('Tuning…');
    const all = await find(radioHorizon(here), signal).catch(() => []);
    if (signal.aborted) return;
    const list = all.filter(s => s.url_resolved !== current?.station.url_resolved)
      .map(s => ({s, snr:radioLink(s, here).snr, repeat:heard.has(s.name)}))
      .filter(t => t.snr > 10)
      .sort((a, b) => a.repeat - b.repeat || b.snr - a.snr).slice(0, 12);
    while (list.length) {
      const best = list.shift(), group = [best.s];
      while (group.length < 4 && list[0]?.repeat === best.repeat && list[0].snr >= best.snr - 4) group.push(list.shift().s);
      const won = await first(group, signal);
      if (signal.aborted) { if (won) drop(won.a); return; }
      if (!won) continue;
      const {s:station, a:el} = won;
      if (!radioLink(station, here).level) { drop(el); continue; }
      const ctx = input.context, source = ctx.createMediaElementSource(el), volume = ctx.createGain();
      volume.gain.value = 0;
      source.connect(volume).connect(input);
      previous = current;
      const channel = {station, el, source, volume, dead:false, lostSince:null};
      current = channel;
      el.onerror = el.onended = () => { channel.dead = true; };
      el.muted = false;
      // The dial has already moved 10% off the outgoing station during lookup.
      sweepStart = ctx.currentTime - (previous ? .16 : 0);
      heard.add(station.name);
      fetch(API + 'url/' + station.stationuuid).catch(() => {}); // the directory counts listeners this way
      break;
    }
    tuning = null;
    retry = current ? 0 : input.context.currentTime + 20;
  }
  function reception(channel) {
    if (!channel || channel.dead || channel.el.readyState < 3) return null;
    return radioLink(channel.station, here);
  }
  power.onclick = () => {
    if (power.disabled) return;
    on = !on; label();
    try { localStorage.setItem('jumper.radio', on ? 'on' : 'off'); } catch {}
    if (!on) stop();
    if (on && !audio.tap()) audio.toggle(); // you asked to hear something
  };
  next.onclick = tune;
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  label();
  // ecf: where you are, or null on the menu. Ten times a second.
  function update(ecf, flying) {
    if (power.disabled) return;
    const landed = wasFlying && !flying, tap = audio.tap();
    here = ecf; wasFlying = flying;
    if (!on || !ecf || !tap || document.hidden) {
      if (current || tuning || retry) stop();
      return;
    }
    if (!input) connect(tap);
    const now = tap.ctx.currentTime;
    const link = reception(current), old = reception(previous);
    const progress = sweepStart === null ? 1 : Math.min(1, (now - sweepStart) / (previous ? 1.6 : .85));
    if (progress === 1 && sweepStart !== null) {
      release(previous); previous = sweepStart = null;
    }
    // Ride through a brief antenna null or decoder stall. Release a lost
    // stream promptly once it sets, ends or fails to come back.
    if (current && progress === 1) {
      if (link?.level) current.lostSince = null;
      else {
        current.lostSince ??= now;
        if (current.dead || link?.elevation <= 0 || now - current.lostSince >= 1.5) {
          release(current); current = null;
        }
      }
    }
    if (landed || (!current && now >= retry)) tune();
    // Drift off the old carrier while waiting for the directory or decoder.
    const mix = radioMix(old, link, tuning ? .9 : progress, now);
    const scale = flying ? .15 : 1; // duck under breathing
    previous?.volume.gain.setTargetAtTime(scale * mix.outgoing, now, .045);
    current?.volume.gain.setTargetAtTime(scale * mix.incoming, now, .045);
    bandwidth.frequency.setTargetAtTime(mix.cutoff, now, .06);
    hiss.gain.setTargetAtTime(scale * mix.hiss, now, .045);
    if (tuning || progress < 1) {
      const dial = old?.mhz && link?.mhz ? (old.mhz + progress * (link.mhz - old.mhz)).toFixed(1) + ' MHz' : '';
      say('Tuning…', dial);
    } else if (link?.level) say(current.station.name.trim(), `${country(current.station)} · ${Math.round(link.km).toLocaleString()} km`);
    else say('Only static', 'No FM in range');
  }
  return {update, setDisabled};
}
