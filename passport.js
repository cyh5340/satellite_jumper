// The log belongs to this browser. Key discoveries by catalog number, never by
// the position of an object in today's list. A retired craft keeps its entry.
function createPassport(storage) {
  const key = 'jumper.passport.v1';
  const groups = {
    starlink: 'Starlink', constellations: 'Other constellations', navigation: 'Navigation',
    comms: 'Geostationary & comms', earth: 'Earth observation & weather', stations: 'Stations',
    other: 'Science & other', junk: 'Space debris'
  };
  const objects = new Map(), places = new Set();
  let closePass = false, serialized = null, dialog;
  const clean = s => typeof s === 'string' ? s.trim().slice(0, 100) : '';
  const validID = n => Number.isSafeInteger(n) && n > 0;
  const groupOf = s => typeof s === 'string' && Object.hasOwn(groups, s) ? s : 'other';
  const altitudeOf = km => Number.isFinite(km) && km >= 0 ? Math.round(km) : null;
  const validDate = t => Number.isFinite(t) && t > 0 && t < 8.64e15;

  // Check for landings from another tab before changing the saved log.
  function read() {
    if (!storage) return;
    let raw;
    try { raw = storage.getItem(key); } catch { storage = null; return; }
    if (raw === serialized) return;
    serialized = raw;
    if (raw === null) {
      // Respect a user clearing site data while another game tab is open.
      objects.clear(); places.clear(); closePass = false;
      return;
    }
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (!data || !Array.isArray(data.objects)) return;
    objects.clear(); places.clear();
    for (const row of data.objects) {
      if (!validID(row?.id) || !clean(row.name)) continue;
      const first = validDate(row.first) ? row.first : null;
      objects.set(row.id, {
        id: row.id, name: clean(row.name), group: groupOf(row.group), first,
        last: validDate(row.last) ? row.last : first, visits: validID(row.visits) ? row.visits : 1,
        altitude: altitudeOf(row.altitude), night: row.night === true, daily: row.daily === true
      });
    }
    if (Array.isArray(data.places)) for (const name of data.places) if (clean(name)) places.add(clean(name));
    closePass = data.closePass === true;
  }
  function save() {
    if (!storage) return;
    serialized = JSON.stringify({objects:[...objects.values()], places:[...places], closePass});
    try { storage.setItem(key, serialized); } catch { storage = null; }
  }
  if (storage === undefined) {
    try { storage = window.localStorage; } catch { storage = null; }
  }
  read();

  function stamps() {
    const all = [...objects.values()], families = new Set(all.map(o => o.group)).size;
    return [
      ['First stop', 'Dock once', all.length > 0, 'M5 12l5 5L20 7'],
      ['Collector', Math.min(all.length,10) + '/10 objects', all.length >= 10, 'M4 18h16M6 13h12M9 8h6M11 4h2'],
      ['Variety', Math.min(families,3) + '/3 families', families >= 3, 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'],
      ['Voyager', Math.min(places.size,5) + '/5 places', places.size >= 5, 'M3 12h18M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 3q-8 9 0 18 8-9 0-18'],
      ['Night shift', 'Dock in shadow', all.some(o => o.night), 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z'],
      ['High orbit', 'Dock ≥35,000 km', all.some(o => o.altitude >= 35000), 'M5 12l7-7 7 7M5 19l7-7 7 7'],
      ['Daily pilot', 'Complete a daily goal', all.some(o => o.daily), 'M4 6h16v14H4zM4 10h16M8 4v4M16 4v4M9 15l2 2 4-4'],
      ['Close pass', 'See debris pass', closePass, 'M3 12l5-5M5 17l8-8M9 20l4-4M17 3l4 1-1 5-4 2-2-4z']
    ];
  }
  function record(input) {
    const id = input?.id, name = clean(input?.name);
    if (!validID(id) || !name) return {fresh:false, stamp:'', country:''};
    read();
    const before = stamps(), previous = objects.get(id), now = Date.now();
    const place = clean(input.country), country = places.has(place) ? '' : place;
    if (country) places.add(country);
    if (input.closePass === true) closePass = true;
    objects.set(id, {
      id, name, group: previous?.group ?? groupOf(input.group),
      first: previous?.first ?? now, last: now, visits: (previous?.visits || 0) + 1,
      altitude: previous?.altitude ?? altitudeOf(input.altitude),
      night: previous?.night || input.night === true, daily: previous?.daily || input.daily === true
    });
    save();
    const stamp = stamps().find((s, i) => s[2] && !before[i][2])?.[0] || '';
    return {fresh:!previous, stamp, country};
  }
  function encounter() {
    if (closePass) return {fresh:false, stamp:''};
    read();
    if (closePass) return {fresh:false, stamp:''};
    closePass = true;
    save();
    return {fresh:true, stamp:'Close pass'};
  }

  const $ = selector => dialog.querySelector(selector);
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const date = new Intl.DateTimeFormat(undefined, {year:'numeric', month:'short', day:'numeric'});
  let showPlaces = false, limit = 20;
  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'passport';
    dialog.setAttribute('aria-labelledby', 'passportTitle');
    dialog.innerHTML = `
      <header><div><h2 id="passportTitle">Orbital passport</h2><p id="passportStats"></p></div>
        <button type="button" aria-label="Close passport" autofocus>×</button></header>
      <section>
        <ul id="passportStamps" aria-label="Flight stamps"></ul>
        <div class="pp-tabs" role="group" aria-label="Collection">
          <button type="button" id="passportObjects">Objects <b></b></button>
          <button type="button" id="passportPlaces">Places <b></b></button>
        </div>
        <p id="passportHelp"></p>
        <div class="pp-controls">
          <input type="search" id="passportSearch" autocomplete="off" maxlength="100">
          <select id="passportFilter" aria-label="Satellite family"><option value="">All families</option></select>
        </div>
        <p id="passportMatches" role="status"></p>
        <ul id="passportList"></ul>
        <button type="button" id="passportMore">Show more</button>
        <p id="passportStorage"></p>
      </section>`;
    document.body.append(dialog);
    $('header button').onclick = () => dialog.close();
    for (const [key, label] of Object.entries(groups)) $('#passportFilter').add(new Option(label, key));
    $('#passportSearch').oninput = $('#passportFilter').onchange = () => { limit = 20; renderList(); };
    $('#passportObjects').onclick = () => switchPage(false);
    $('#passportPlaces').onclick = () => switchPage(true);
    $('#passportMore').onclick = () => { limit += 20; renderList(); };
  }
  function switchPage(geography) {
    showPlaces = geography;
    limit = 20;
    $('#passportObjects').setAttribute('aria-pressed', !geography);
    $('#passportPlaces').setAttribute('aria-pressed', geography);
    $('#passportHelp').textContent = geography ?
      'Approximate countries and territories beneath you at docking. Ocean landings and some small islands have no label.' :
      'Dock to collect an object. Revisit it to add another landing. Your latest visit appears first.';
    const filter = $('#passportFilter'), search = $('#passportSearch');
    filter.hidden = geography;
    filter.value = search.value = '';
    search.placeholder = geography ? 'Search places' : 'Name or NORAD ID';
    search.setAttribute('aria-label', search.placeholder);
    renderList();
  }
  function renderList() {
    const query = $('#passportSearch').value.trim().toLowerCase(), family = $('#passportFilter').value;
    const rows = showPlaces ? [...places].filter(p => p.toLowerCase().includes(query)).sort((a,b) => a.localeCompare(b)) :
      [...objects.values()].filter(o => (!family || o.group === family) &&
        (!query || o.name.toLowerCase().includes(query) || String(o.id).includes(query))).sort((a,b) => b.last - a.last);
    const list = $('#passportList'), total = showPlaces ? places.size : objects.size;
    list.classList.toggle('pp-places', showPlaces);
    list.replaceChildren();
    for (const row of rows.slice(0, limit)) {
      if (showPlaces) { list.append(el('li', row)); continue; }
      const item = el('li'), details = el('div'), visits = el('div');
      details.append(el('strong', row.name), el('span', 'NORAD ' + row.id + ' · ' + groups[row.group]));
      const facts = [];
      if (row.first) facts.push('First visit ' + date.format(row.first));
      if (row.altitude != null) facts.push(row.altitude.toLocaleString() + ' km up');
      if (facts.length) details.append(el('span', facts.join(' · ')));
      visits.append(el('b', row.visits.toLocaleString()), el('span', row.visits === 1 ? 'landing' : 'landings'));
      item.append(details, visits);
      list.append(item);
    }
    const more = rows.length > limit;
    $('#passportMore').hidden = !more;
    $('#passportMatches').textContent = !total ? (showPlaces ? 'No places yet. Try a landing over land.' : 'Your first landing will appear here.') :
      !rows.length ? 'No matches. Try another search.' : (more || rows.length < total ? 'Showing ' + Math.min(limit,rows.length) + ' of ' + rows.length : '');
  }
  function open() {
    read();
    if (!dialog) build();
    const visits = [...objects.values()].reduce((n, o) => n + o.visits, 0), badges = stamps();
    $('#passportStats').textContent = visits.toLocaleString() + (visits === 1 ? ' landing' : ' landings') +
      ' · ' + badges.filter(s => s[2]).length + ' of ' + badges.length + ' stamps';
    $('#passportStamps').replaceChildren(...badges.map(([name, hint, earned, path]) => {
      const item = el('li');
      item.classList.toggle('pp-earned', earned);
      item.innerHTML = `<i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${path}"/></svg></i>`;
      item.append(el('strong', name), el('span', hint));
      item.setAttribute('aria-label', name + ' · ' + hint + (earned ? ' · Earned' : ' · Locked'));
      return item;
    }));
    $('#passportObjects b').textContent = objects.size.toLocaleString();
    $('#passportPlaces b').textContent = places.size.toLocaleString();
    $('#passportStorage').textContent = storage ? 'Saved in this browser.' : 'Storage unavailable. New discoveries last until you close or reload this tab.';
    switchPage(false);
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  return {record, encounter, open, has: id => objects.has(id), get count() { return objects.size; }};
}
