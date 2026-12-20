/* JDBK fährt mit – Web-App (Testversion) */
(function () {
  const API = window.JDBK_API;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = v => (+v).toFixed(2).replace('.', ',') + ' €';
  const km1 = v => v.toFixed(1).replace('.', ',');
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const monthName = m => { const p = m.split('-'); return MONTHS[+p[1] - 1] + ' ' + p[0]; };
  const dmy = d => { const p = d.split('-'); return p[2] + '.' + p[1] + '.'; };
  const dirN = d => d === 'hin' ? 'Hinweg' : 'Rückweg';
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } }, del: k => { try { localStorage.removeItem(k); } catch (e) { } } };
  const BDESC = { 'Pünktlich bezahlt': 'keine Abrechnung länger als 7 Tage nach Monatsende offen', 'Zuverlässig': 'ab 3 Fahrten und unter 5 % Absagen', 'Pünktlich am Treffpunkt': 'mindestens 3-mal „war pünktlich“ bekommen', 'Angenehme Fahrt': 'mindestens 3 positive Rückmeldungen', 'Erfahren': 'ab 20 Fahrten' };
  const ICON = {
    start: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    suchen: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    anbieten: '<path d="M5 17h14l-1.5-6a2 2 0 0 0-2-1.5h-7a2 2 0 0 0-2 1.5z"/><circle cx="8" cy="18" r="1.5"/><circle cx="16" cy="18" r="1.5"/>',
    kalender: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    kosten: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>'
  };
  const TABN = { start: 'Start', suchen: 'Suchen', anbieten: 'Anbieten', kalender: 'Kalender', kosten: 'Kosten', chat: 'Chat' };

  let token = LS.get('jdbk_token');
  let S = null; // Daten vom Server
  const UI = { tab: 'start', chat: null, q: null, draft: null, fbOpen: null, cancelOpen: null, busy: false, admin: null };

  // ---------- Server ----------
  async function call(action, data) {
    const res = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action, token }, data || {})) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'Unbekannter Fehler');
    return j;
  }
  function absorb(j) { S = j; Object.assign(PLACES, S.places || {}); Object.assign(ROUTES, S.routes || {}); }
  async function refresh() { absorb(await call('state')); render(); }
  // Fehlende Straßenstrecken für die Suche direkt bei OSRM holen (eine Anfrage), danach neu zeichnen.
  try { Object.assign(ROUTES, JSON.parse(LS.get('jdbk_routes') || '{}')); } catch (e) { }
  let routing = false; const tried = {};
  async function loadRoutes(names) {
    names = names.filter((n, i) => ptOf(n) && names.indexOf(n) === i);
    const tk = names.slice().sort().join('|');
    if (routing || tried[tk] || !missingPairs(names).length || names.length > 40) return;
    routing = true; tried[tk] = 1;
    try {
      const j = await call('routes', { names });
      Object.assign(ROUTES, j.routes || {});
      const keep = {}; Object.keys(ROUTES).forEach(k => keep[k] = ROUTES[k]); LS.set('jdbk_routes', JSON.stringify(keep));
    } catch (e) { }
    routing = false;
    if (UI.tab === 'suchen') render();
  }
  async function act(action, data, okText) {
    if (UI.busy) return;
    UI.busy = true; document.body.style.cursor = 'progress';
    document.querySelectorAll('main button').forEach(b => b.disabled = true);
    try { await call(action, data); if (okText) toast(okText); await refresh(); return true; }
    catch (e) { toast(e.message, true); render(); return false; }
    finally { UI.busy = false; document.body.style.cursor = ''; }
  }
  function toast(t, err) { const e = $('#toast'); e.textContent = t; e.classList.toggle('err', !!err); e.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('on'), err ? 5000 : 2600); }

  // ---------- Hilfen ----------
  const U = id => (S && S.users[id]) || { id, name: 'Unbekannt', klasse: '', place: '', badges: [] };
  const offer = id => S.offers.find(o => o.id === id);
  const bdgs = l => l && l.length ? `<div class="bdgs">${l.map(b => `<span class="bdg">${esc(b)}</span>`).join('')}</div>` : '';
  const placeOpts = sel => Object.keys(PLACES).sort((a, b) => a.localeCompare(b, 'de')).map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('') + '<option value="__other">Anderer Ort … (eintippen)</option>';
  // Ortsfeld mit Ortssuche (OpenStreetMap) für Orte, die nicht in der Liste stehen
  const placeField = (id, sel, label, extra) => `<label>${label}<select id="${id}"${extra || ''}>${placeOpts(sel)}</select></label>
    <div class="card soft" id="${id}-finder" hidden><b>Anderen Ort suchen</b><p class="mut">Ort oder Stadtteil eintippen, z. B. „Brauweiler“ oder „Köln-Heimersdorf“. Gespeichert wird nur die ungefähre Lage (ca. 1 km).</p>
      <div class="send" style="position:static;padding:0"><input id="${id}-q" placeholder="Ort oder Stadtteil" autocomplete="off"><button type="button" class="pri" data-act="pfsearch" data-for="${id}">Suchen</button></div>
      <div id="${id}-res" class="chips" style="margin-top:8px"></div></div>`;
  function placeName(r) {
    const a = r.address || {};
    const city = a.city || a.town || a.village || a.municipality || '';
    const sub = a.suburb || a.city_district || a.borough || a.quarter || a.hamlet || '';
    if (/^(Köln|Cologne)$/.test(city)) return sub ? 'Köln-' + sub : 'Köln';
    if (!city) return sub || r.name || String(r.display_name || '').split(',')[0];
    return sub && sub !== city ? city + '-' + sub : city;
  }
  async function placeSearch(id) {
    const q = ($('#' + id + '-q').value || '').trim(), box = $('#' + id + '-res');
    if (q.length < 2) { box.innerHTML = '<span class="mut">Bitte mindestens 2 Buchstaben eingeben.</span>'; return; }
    box.innerHTML = '<span class="mut">Suche …</span>';
    try {
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&countrycodes=de&accept-language=de&q=' + encodeURIComponent(q);
      const list = await fetch(url).then(r => r.json());
      const seen = {}, out = [];
      list.forEach(r => {
        const lat = Math.round(+r.lat * 100) / 100, lon = Math.round(+r.lon * 100) / 100, name = placeName(r);
        if (!name || seen[name] || kmBetween(SCHOOL, [lat, lon]) > 110) return;
        seen[name] = 1; out.push({ name, lat, lon, km: Math.round(kmBetween(SCHOOL, [lat, lon])) });
      });
      box.innerHTML = out.map(o => `<button type="button" data-act="pfpick" data-for="${id}" data-name="${esc(o.name)}" data-lat="${o.lat}" data-lon="${o.lon}">${esc(o.name)} <span class="mut">· ca. ${o.km} km</span></button>`).join('') || '<span class="mut">Nichts gefunden (oder zu weit weg). Probier eine andere Schreibweise.</span>';
    } catch (e) { box.innerHTML = '<span class="mut">Die Ortssuche ist gerade nicht erreichbar.</span>'; }
  }
  function placePick(id, name, lat, lon) {
    if (!PLACES[name]) PLACES[name] = [lat, lon];
    const sel = $('#' + id); sel.innerHTML = placeOpts(name); sel.value = name;
    $('#' + id + '-finder').hidden = true;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const withCoords = name => ({ place: name, lat: PLACES[name] ? PLACES[name][0] : '', lon: PLACES[name] ? PLACES[name][1] : '' });
  const cancelled = (b, d) => S.cancels.some(c => c.bookingId === b.id && c.date === d);
  function nextDates(day, n, from) {
    const out = [], wd = DAYS.indexOf(day) + 1; const d = new Date((from || S.today) + 'T12:00:00');
    while (out.length < n) { if (d.getDay() === wd) out.push(ymd(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  const pairOf = (a, b) => [a, b].sort().join('|');
  function chatPartners() {
    const ids = {};
    S.bookings.forEach(b => { const o = b.riderId === S.me.id ? b.driverId : b.riderId; ids[o] = ids[o] || ''; });
    S.msgs.forEach(m => { const o = m.pair.split('|').find(x => x !== S.me.id); if (o) ids[o] = m.ts > (ids[o] || '') ? m.ts : ids[o]; });
    return Object.keys(ids).sort((a, b) => (ids[b] || '').localeCompare(ids[a] || ''));
  }
  const seenKey = () => 'jdbk_seen_' + S.me.id;
  function unread() {
    const seen = LS.get(seenKey()) || '';
    return S.msgs.some(m => m.from !== S.me.id && m.ts > seen);
  }
  const openBills = () => S.bills.filter(x => x.rider === S.me.id && x.closed && x.status !== 'bestätigt');

  // ---------- Ansichten ----------
  const V = {};
  V.start = function () {
    const me = S.me, t = S.today;
    const asR = S.bookings.filter(b => b.riderId === me.id && (b.status === 'angefragt' || b.status === 'bestätigt'));
    const asD = S.bookings.filter(b => b.driverId === me.id && b.status === 'bestätigt');
    const req = S.bookings.filter(b => b.driverId === me.id && b.status === 'angefragt');
    const late = S.bills.filter(x => x.rider === me.id && x.closed && x.status === 'offen' && x.daysOpen > 7);
    let h = `<h2>Hallo ${esc(me.name.split(' ')[0])}</h2>${bdgs(me.badges)}`;
    if (me.status === 'wartet') h += `<div class="card soft"><b>Warte auf Freigabe</b><p class="mut">Du bist unter 18. Sobald die Schule das Einverständnis deiner Eltern freigegeben hat, kannst du Fahrten anfragen. Suchen kannst du schon jetzt.</p></div>`;
    late.forEach(x => h += `<div class="card bill offen"><b>Erinnerung</b><p class="mut">Deine Abrechnung ${monthName(x.month)} an ${esc(U(x.driver).name)} (${money(x.amount)}) ist seit ${x.daysOpen} Tagen offen.</p><div class="acts"><button class="pri" data-tab="kosten">Zur Abrechnung</button></div></div>`);
    S.feedback.forEach(f => {
      const n = esc(U(f.about).name);
      h += UI.fbOpen === f.bookingId + f.date
        ? `<div class="card"><b>Was war das Problem?</b><p class="mut">Geht vertraulich an die Ansprechperson der Schule. ${n} sieht nicht, dass du es warst.</p><div class="f"><textarea id="fb-text" maxlength="300" placeholder="Kurz beschreiben (freiwillig)"></textarea></div><div class="acts"><button class="pri" data-act="fbsend" data-b="${f.bookingId}" data-d="${f.date}">Vertraulich senden</button><button class="ghost" data-act="fbback">Abbrechen</button></div></div>`
        : `<div class="card"><b>Wie war die Fahrt mit ${n} am ${dmy(f.date)}?</b><p class="mut">Freiwillig, ein Tipp genügt.</p><div class="chips"><button data-act="fb" data-k="gut" data-b="${f.bookingId}" data-d="${f.date}">Alles gut</button><button data-act="fb" data-k="puenktlich" data-b="${f.bookingId}" data-d="${f.date}">War pünktlich</button><button data-act="fbprob" data-id="${f.bookingId + f.date}">Gab ein Problem</button></div></div>`;
    });
    if (req.length) {
      h += `<h3>Anfragen an dich</h3>` + req.map(b => { const r = U(b.riderId); return `<div class="card"><div class="row"><b>${esc(r.name)} <span class="mut">${esc(r.klasse)}</span></b><span class="tag pend">neu</span></div>${bdgs(r.badges)}<p class="mut">jeden ${DAYN[b.day]}, ${dirN(b.dir)} · ${b.dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${b.pick} in ${esc(r.place)} · ${b.price ? money(b.price) + ' pro Fahrt' : 'kostenlos'}</p><div class="acts"><button class="pri" data-act="answer" data-id="${b.id}" data-ok="1">Annehmen</button><button data-act="answer" data-id="${b.id}">Ablehnen</button><button class="ghost" data-act="chat" data-id="${b.riderId}">Chat</button></div></div>`; }).join('');
    }
    h += `<h3>Deine Mitfahrten</h3>`;
    h += asR.length ? asR.map(b => rideCard(b, b.driverId, true)).join('') : `<div class="empty">Noch keine Mitfahrten. Unter „Suchen“ findest du passende Fahrgemeinschaften.</div>`;
    if (asD.length) h += `<h3>Du nimmst mit</h3>` + asD.map(b => rideCard(b, b.riderId, false)).join('');
    const mine = S.offers.filter(o => o.userId === me.id);
    if (mine.length) h += `<p class="note" style="margin-top:14px">Du hast ${mine.length} aktive${mine.length === 1 ? 's Angebot' : ' Angebote'} – siehe „Anbieten“.</p>`;
    return h;
  };
  function rideCard(b, otherId, isRider) {
    const o = U(otherId), nd = nextDates(b.day, 4);
    const next = nd.find(d => !cancelled(b, d));
    const tag = b.status === 'bestätigt' ? '<span class="tag ok">bestätigt</span>' : '<span class="tag pend">angefragt</span>';
    let h = `<div class="card"><div class="row"><b>${DAYN[b.day]} · ${dirN(b.dir)}</b>${tag}</div><p class="mut">${isRider ? 'mit' : 'nimmst mit:'} ${esc(o.name)} · ${b.dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${b.pick}${isRider ? '' : ' in ' + esc(o.place)} · ${b.price ? money(b.price) + ' pro Fahrt' : 'kostenlos'}</p>`;
    if (b.status === 'bestätigt') {
      const cs = nd.filter(d => cancelled(b, d));
      h += `<p class="mut">Nächste Fahrt: <b>${next ? dmy(next) : '–'}</b>${cs.length ? ' · abgesagt: ' + cs.map(dmy).join(', ') : ''}</p>`;
      if (UI.cancelOpen === b.id) h += `<p class="mut">Welchen Termin absagen?</p><div class="chips">${nd.filter(d => !cancelled(b, d)).map(d => `<button data-act="cancel" data-id="${b.id}" data-d="${d}">${dmy(d)}</button>`).join('')}<button class="ghost" data-act="cancelback">Abbrechen</button></div>`;
    }
    h += `<div class="acts"><button data-act="chat" data-id="${otherId}">Chat</button>${b.status === 'bestätigt' ? `<button data-act="cancelopen" data-id="${b.id}">Termin absagen</button>` : ''}<button class="ghost" data-act="end" data-id="${b.id}">${b.status === 'angefragt' ? 'Anfrage zurückziehen' : 'Beenden'}</button></div></div>`;
    return h;
  }

  V.suchen = function () {
    const q = UI.q || (UI.q = { from: S.me.place, day: DAYS[Math.max(0, Math.min(4, new Date().getDay() - 1))], dir: 'hin', time: '07:45' });
    const res = [];
    const dayOffers = S.offers.filter(o => o.userId !== S.me.id && o.days.indexOf(q.day) >= 0);
    loadRoutes([q.from, 'SCHOOL'].concat(dayOffers.map(o => o.place)));
    S.offers.forEach(o => {
      if (o.userId === S.me.id || o.days.indexOf(q.day) < 0 || !(q.dir === 'hin' ? o.arr : o.back)) return;
      const taken = S.taken[o.id + '|' + q.day + '|' + q.dir] || 0;
      const m = quote(o, q.from, q.dir, taken); if (!m || !m.fits) return;
      const t = q.dir === 'hin' ? o.arr : o.back;
      const diff = q.dir === 'hin' ? mins(q.time) - mins(t) : mins(t) - mins(q.time);
      if (diff < 0 || diff > CFG.win) return;
      res.push(Object.assign(m, { o, taken, full: taken >= o.seats, score: m.detMin * 2 + diff / 5 }));
    });
    res.sort((a, b) => a.full - b.full || a.score - b.score);
    let h = `<h2>Mitfahrt suchen</h2><div class="f">
      ${placeField('q-from', q.from, 'Startort')}
      <div class="f2"><label>Tag<select id="q-day">${DAYS.map(d => `<option value="${d}"${d === q.day ? ' selected' : ''}>${DAYN[d]}</option>`).join('')}</select></label>
      <label>${q.dir === 'hin' ? 'Ankunft spätestens' : 'Unterricht endet'}<input type="time" id="q-time" value="${q.time}"></label></div>
      <div class="seg"><button data-act="dir" data-id="hin" class="${q.dir === 'hin' ? 'on' : ''}">Hinweg</button><button data-act="dir" data-id="rueck" class="${q.dir === 'rueck' ? 'on' : ''}">Rückweg</button></div></div>
      <p class="mut">${res.length} passende Fahrt${res.length === 1 ? '' : 'en'} · Umweg so groß, wie die Fahrenden es erlauben · Zeitfenster ${CFG.win} Min.${routing ? ' · Straßenrouten werden berechnet …' : ''}</p>`;
    h += res.map((m, i) => {
      const d = U(m.o.userId);
      const mineB = S.bookings.find(b => b.offerId === m.o.id && b.riderId === S.me.id && b.day === q.day && b.dir === q.dir && (b.status === 'angefragt' || b.status === 'bestätigt'));
      const btn = mineB ? `<button disabled>${mineB.status === 'bestätigt' ? 'bestätigt' : 'angefragt'}</button>` : m.full ? '<button disabled>voll</button>' : S.me.status !== 'aktiv' ? '<button disabled>erst nach Freigabe</button>' : `<button class="pri" data-act="book" data-id="${m.o.id}">Anfragen</button>`;
      return `<div class="card"><div class="row"><b>${esc(d.name)} <span class="mut" style="font-weight:600">${esc(d.klasse)}</span></b>${i === 0 && !m.full ? '<span class="tag pend">beste Wahl</span>' : ''}</div>${bdgs(d.badges)}
        <p class="mut">${q.dir === 'hin' ? 'Abholung' : 'Ankunft bei dir'} ca. ${m.pick} · Umweg für ${esc(d.name.split(' ')[0])}: +${m.detMin} Min. (${km1(m.det)} km, erlaubt bis ${m.maxDet} Min.) · fährt ab ${esc(m.o.place)}${m.real ? '' : ' · geschätzt'}</p>
        <p style="margin:4px 0"><b>${m.price ? money(m.price) + ' pro Fahrt' : 'kostenlos'}</b> · ${m.o.seats - m.taken} von ${m.o.seats} Plätzen frei</p>
        ${m.capped ? `<p class="mut">Gedeckelt: ${m.riders} Mitfahrende teilen sich höchstens ${money(CFG.cap)} pro km.</p>` : ''}
        <div class="acts">${btn}<button class="ghost" data-act="chat" data-id="${m.o.userId}">Frage stellen</button></div></div>`;
    }).join('') || `<div class="empty">Gerade keine passende Fahrt. Probier einen anderen Tag, die andere Richtung oder einen Ort in der Nähe.</div>`;
    return h;
  };

  V.anbieten = function () {
    const me = S.me, mine = S.offers.filter(o => o.userId === me.id);
    let h = `<h2>Fahrt anbieten</h2>`;
    if (me.u18) return h + `<div class="card soft"><b>Erst ab 18</b><p class="mut">Fahrten anbieten können nur volljährige Schüler*innen. Mitfahren kannst du nach der Freigabe trotzdem.</p></div>`;
    // Pro Tag höchstens eine Hin- und eine Rückfahrt: belegte Tage je Richtung
    const busyH = [], busyR = [];
    mine.forEach(o => o.days.forEach(x => { if (o.arr && busyH.indexOf(x) < 0) busyH.push(x); if (o.back && busyR.indexOf(x) < 0) busyR.push(x); }));
    const fullDays = DAYS.filter(x => busyH.indexOf(x) >= 0 && busyR.indexOf(x) >= 0);
    const d = UI.draft || (UI.draft = { place: me.place, days: DAYS.slice(), hin: busyH.length < 5, rueck: busyR.length < 5, arr: '07:40', back: '15:30', seats: '3', free: false, maxDet: '10' });
    const blocked = x => (d.hin && busyH.indexOf(x) >= 0) || (d.rueck && busyR.indexOf(x) >= 0);
    UI.dayOk = DAYS.filter(x => !blocked(x)); // Auswahl bleibt erhalten, belegte Tage zählen nur nicht mit
    const why = x => busyH.indexOf(x) >= 0 && busyR.indexOf(x) >= 0 ? 'Hin- und Rückfahrt schon angeboten' : busyH.indexOf(x) >= 0 ? 'Hinfahrt schon angeboten' : 'Rückfahrt schon angeboten';
    const trip = (k, label, sub, tid, val, tlabel) => `<div class="trip${d[k] ? ' on' : ''}">
        <label class="trip-h"><span><span class="trip-t">${label}</span><span class="trip-s">${sub}</span></span><input type="checkbox" class="sw" id="d-${k}"${d[k] ? ' checked' : ''} aria-label="${label} anbieten"></label>
        ${d[k] ? `<label class="trip-time">${tlabel}<input type="time" id="${tid}" value="${val}"></label>` : `<p class="trip-off">Keine ${label} – zum Anbieten einschalten</p>`}
      </div>`;
    if (fullDays.length === 5) h += `<div class="card soft"><b>Alle Schultage sind belegt</b><p class="mut">Du bietest schon an jedem Tag eine Hin- und eine Rückfahrt an. Wenn du Zeiten ändern willst, beende erst das passende Angebot unten.</p></div>`;
    else h += `<div class="f">
      ${placeField('d-place', d.place, 'Startort')}
      <div><p style="font-size:14px;font-weight:600;margin:0 0 6px">Welche Fahrten bietest du an?</p>
      <div class="trips">${trip('hin', 'Hinfahrt', 'zur Schule', 'd-arr', d.arr, 'Ankunft an der Schule')}${trip('rueck', 'Rückfahrt', 'nach Hause', 'd-back', d.back, 'Abfahrt ab Schule')}</div>
      ${!d.hin && !d.rueck ? '<p class="trip-warn">Bitte mindestens eine Fahrt einschalten.</p>' : ''}</div>
      <div><p style="font-size:14px;font-weight:600;margin:0 0 4px">Wochentage</p><div class="days">${DAYS.map(x => blocked(x) ? `<button class="busy" disabled title="${DAYN[x]}: ${why(x)}">${x}</button>` : `<button data-act="dday" data-id="${x}" class="${d.days.indexOf(x) >= 0 ? 'on' : ''}" aria-pressed="${d.days.indexOf(x) >= 0}">${x}</button>`).join('')}</div><p class="days-key">Grün: Ich fahre zur Schule · Rot: kein Schultag${DAYS.some(blocked) ? ' · Grau: schon angeboten' : ''}</p></div>
      <p class="note">Pro Tag kannst du eine Hin- und eine Rückfahrt anbieten. Für andere Zeiten an einem belegten Tag beende erst das alte Angebot.</p>
      <div class="f2"><label>Freie Plätze<select id="d-seats">${[1, 2, 3, 4].map(n => `<option${String(n) === d.seats ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="chk" style="align-self:end;min-height:44px"><input type="checkbox" id="d-free"${d.free ? ' checked' : ''}> kostenlos mitnehmen</label></div>
      <label>Wie viel Umweg ist für dich okay?<select id="d-maxdet">${DETOURS.map(n => `<option value="${n}"${String(n) === String(d.maxDet) ? ' selected' : ''}>bis ${n} Minuten${n === 3 ? ' (nur direkt auf meinem Weg)' : ''}</option>`).join('')}</select></label>
      <button class="pri" data-act="offer">Angebot veröffentlichen</button>
      <p class="note">Der Preis pro Mitfahrt wird automatisch berechnet (${money(CFG.ppk)} pro km Strecke der Mitfahrenden, alle zusammen höchstens ${money(CFG.cap)} pro gefahrenem km).</p></div>`;
    if (mine.length) h += `<h3>Deine Angebote</h3>` + mine.map(o => {
      const n = S.bookings.filter(b => b.offerId === o.id && b.status === 'bestätigt').length;
      return `<div class="card"><div class="row"><b>${o.days.join(', ')}</b><span class="tag">${o.arr && o.back ? 'Hin + Rück' : o.arr ? 'nur Hin' : 'nur Rück'}</span><span class="tag">${o.seats} Plätze</span></div><p class="mut">ab ${esc(o.place)} · ${o.arr ? 'Hinfahrt: Ankunft ' + o.arr : 'keine Hinfahrt'} · ${o.back ? 'Rückfahrt: ab ' + o.back : 'keine Rückfahrt'} · Umweg bis ${o.maxDet} Min. · ${o.free ? 'kostenlos' : 'mit Kostenbeteiligung'} · ${n} feste Mitfahrt${n === 1 ? '' : 'en'}</p><div class="acts"><button class="ghost" data-act="offerend" data-id="${o.id}">Angebot beenden</button></div></div>`;
    }).join('');
    return h;
  };

  V.kalender = function () {
    const base = new Date(S.today + 'T12:00:00'); const wd = base.getDay() || 7;
    let h = '';
    [0, 7].forEach(off => {
      const mon = new Date(base); mon.setDate(base.getDate() - wd + 1 + off);
      const dates = DAYS.map((x, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return ymd(d); });
      h += `<h3>${off ? 'Nächste Woche' : 'Diese Woche'}</h3><table class="cal"><thead><tr><th>Tag</th><th>Hinweg</th><th>Rückweg</th></tr></thead><tbody>`;
      DAYS.forEach((day, i) => {
        const date = dates[i];
        const cell = dir => {
          let c = S.bookings.filter(b => b.day === day && b.dir === dir && b.status === 'bestätigt').map(b => {
            const me = b.riderId === S.me.id, o = U(me ? b.driverId : b.riderId), x = cancelled(b, date);
            return `<div class="${me ? '' : 'me'}">${x ? '<s>' : ''}${me ? 'mit ' : 'nimmst mit: '}${esc(o.name.split(' ')[0])} ${b.pick}${x ? '</s> abgesagt' : ''}</div>`;
          }).join('');
          c += S.offers.filter(o => o.userId === S.me.id && o.days.indexOf(day) >= 0 && (dir === 'hin' ? o.arr : o.back)).map(o => `<div class="me">Du fährst ${dir === 'hin' ? o.arr : o.back}</div>`).join('');
          return c || '<span class="mut">–</span>';
        };
        h += `<tr><th>${day} ${dmy(date)}</th><td>${cell('hin')}</td><td>${cell('rueck')}</td></tr>`;
      });
      h += '</tbody></table>';
    });
    return `<h2>Kalender</h2>` + h + `<p class="note">Gelb: du fährst selbst. Grau: du fährst mit. Einzelne Termine sagst du auf der Startseite ab.</p>`;
  };

  V.kosten = function () {
    const me = S.me;
    const tg = s => `<span class="tag ${s === 'bestätigt' ? 'ok' : s === 'gemeldet' ? 'pend' : 'warn'}">${{ offen: 'offen', gemeldet: 'als bezahlt gemeldet', 'bestätigt': 'bestätigt', unklar: 'unklar' }[s]}</span>`;
    const sort = l => l.slice().sort((a, b) => b.month.localeCompare(a.month));
    const pay = sort(S.bills.filter(x => x.rider === me.id)), get = sort(S.bills.filter(x => x.driver === me.id));
    let h = `<h2>Kosten</h2><p class="mut">Gezahlt wird untereinander – bar, per PayPal oder Überweisung. Die App rechnet und merkt sich den Status. Abgerechnet wird pro Monat und Fahrgemeinschaft.</p>`;
    h += `<h3>Du zahlst</h3>` + (pay.map(x => {
      const o = U(x.driver);
      let a = '';
      if (x.status === 'offen' || x.status === 'unklar') a = `${x.status === 'unklar' ? `<p class="mut">${esc(o.name)} hat „nicht erhalten“ gemeldet. Bitte klärt das im Chat.</p>` : ''}<p class="mut" style="margin-top:6px">Bezahlt? Dann melde es hier:</p><div class="acts"><button class="pri" data-act="pay" data-id="${esc(x.key)}" data-via="bar">Bar</button><button class="pri" data-act="pay" data-id="${esc(x.key)}" data-via="PayPal">PayPal</button><button class="pri" data-act="pay" data-id="${esc(x.key)}" data-via="Überweisung">Überweisung</button></div>`;
      if (x.status === 'gemeldet') a = `<p class="mut">Gemeldet (${esc(x.via)}). Warte auf Bestätigung von ${esc(o.name)}.</p>`;
      if (x.status === 'bestätigt') a = `<p class="mut">Bezahlt${x.via ? ' (' + esc(x.via) + ')' : ''} und von ${esc(o.name)} bestätigt.</p>`;
      return `<div class="card bill ${x.status}"><div class="row"><b>${monthName(x.month)} · an ${esc(o.name)}</b>${tg(x.status)}</div><div class="row"><span class="mut">${x.n} Fahrt${x.n === 1 ? '' : 'en'}${x.closed ? '' : ' · Monat läuft noch'}</span><span class="amt">${money(x.amount)}</span></div>${x.closed && x.status === 'offen' && x.daysOpen > 7 ? `<p class="mut" style="color:var(--warn)">seit ${x.daysOpen} Tagen offen</p>` : ''}${a}</div>`;
    }).join('') || `<div class="empty">Noch nichts zu zahlen. Kostenlose Fahrten erscheinen hier nicht.</div>`);
    h += `<h3>Du bekommst</h3>` + (get.map(x => {
      const o = U(x.rider);
      let a = '';
      if (x.status !== 'bestätigt') a = `<div class="acts"><button class="pri" data-act="rcv" data-id="${esc(x.key)}">Geld erhalten</button>${x.status === 'gemeldet' ? `<button class="ghost" data-act="norcv" data-id="${esc(x.key)}">Nicht erhalten</button>` : ''}</div>`;
      return `<div class="card bill ${x.status}"><div class="row"><b>${monthName(x.month)} · von ${esc(o.name)}</b>${tg(x.status)}</div><div class="row"><span class="mut">${x.n} Fahrt${x.n === 1 ? '' : 'en'}${x.status === 'gemeldet' ? ' · gemeldet: ' + esc(x.via) : ''}${x.closed ? '' : ' · Monat läuft noch'}</span><span class="amt">${money(x.amount)}</span></div>${a}</div>`;
    }).join('') || `<div class="empty">Noch keine Einnahmen.</div>`);
    return h + `<p class="note">Obergrenze: alle Mitfahrenden einer Fahrt zusammen höchstens ${money(CFG.cap)} pro gefahrenem km. Die Schule sieht nur anonyme Zahlen.</p>`;
  };

  V.chat = function () {
    if (UI.chat) {
      const o = U(UI.chat), pair = pairOf(S.me.id, UI.chat), ms = S.msgs.filter(m => m.pair === pair);
      const last = ms.length ? ms[ms.length - 1].ts : ''; if (last > (LS.get(seenKey()) || '')) LS.set(seenKey(), last);
      return `<button class="ghost" data-act="chatback">← Alle Chats</button><h2 style="margin-top:6px">${esc(o.name)} <span class="mut" style="font-size:16px">${esc(o.klasse)}</span></h2>${bdgs(o.badges)}
        <div class="msgs">${ms.map(m => `<div class="bub ${m.from === 'system' ? 'sys' : m.from === S.me.id ? 'me' : 'them'}">${esc(m.text)}<time>${dmy(m.ts.slice(0, 10))} ${m.ts.slice(11, 16)}</time></div>`).join('') || '<p class="mut">Noch keine Nachrichten.</p>'}</div>
        <div class="chips">${['Bin 5 Minuten später', 'Bin da', 'Heute fahre ich nicht mit', 'Danke fürs Mitnehmen!'].map(t => `<button data-act="chip">${t}</button>`).join('')}</div>
        <div class="send"><input id="msg" maxlength="500" placeholder="Nachricht schreiben" aria-label="Nachricht"><button class="pri" data-act="send">Senden</button></div>
        <p class="note">Keine Handynummern nötig. Bei Problemen: Feedback „Gab ein Problem“ nach der Fahrt.</p>`;
    }
    const ps = chatPartners();
    return `<h2>Chats</h2>` + (ps.map(id => { const ms = S.msgs.filter(m => m.pair === pairOf(S.me.id, id)); const l = ms[ms.length - 1]; return `<button class="card list-btn" data-act="chat" data-id="${id}"><b>${esc(U(id).name)}</b><span class="mut" style="display:block">${l ? esc(l.text) : 'Noch keine Nachrichten'}</span></button>`; }).join('') || `<div class="empty">Noch keine Chats. Sie entstehen, sobald du eine Fahrt anfragst oder jemandem eine Frage stellst.</div>`);
  };

  V.profil = function () {
    const me = S.me;
    return `<h2>${esc(me.name)}</h2><p class="mut">${esc(me.klasse)} · wohnt in ${esc(me.place)} (für andere nur der Ort sichtbar)</p>
      ${me.u18 ? `<div class="card"><div class="row"><b>Unter 18</b><span class="tag ${me.status === 'aktiv' ? 'ok' : 'warn'}">${me.status === 'aktiv' ? 'Einverständnis freigegeben' : 'wartet auf Freigabe'}</span></div><p class="mut">Die Schule gibt dich frei, sobald das Einverständnis deiner Eltern vorliegt.</p></div>` : ''}
      <div class="card"><b>Wohnort ändern</b><div class="f">${placeField('p-place', me.place, 'Wohnort / Stadtteil')}<button class="pri" data-act="saveplace">Wohnort speichern</button></div><p class="note">Gilt für neue Anfragen. Bestehende Fahrgemeinschaften bleiben, wie sie sind.</p></div>
      <div class="card"><b>Deine Abzeichen</b><p class="mut">Andere sehen nur die erreichten.</p>${Object.keys(BDESC).map(b => { const has = me.badges.indexOf(b) >= 0; return `<div class="li"><span class="bdg${has ? '' : ' off'}">${b}</span><span class="mut" style="font-size:14px">${has ? 'erreicht' : BDESC[b]}</span></div>`; }).join('')}</div>
      <div class="card soft"><b>Testversion</b><p class="mut">Dein Zugang ist nur auf diesem Gerät gespeichert. Wenn du dich abmeldest, kommst du nicht mehr in dieses Konto zurück.</p><div class="acts"><button class="ghost" data-act="logout">Auf diesem Gerät abmelden</button></div></div>`;
  };

  // ---------- Registrierung ----------
  function renderRegister() {
    $('#root').innerHTML = `<div class="app"><div class="hero"><h1>JDBK fährt mit</h1><p>Gemeinsam zur Schule: Fahrgemeinschaften am Joseph-DuMont-Berufskolleg finden und planen.</p></div>
      <main style="padding-bottom:30px"><div class="card soft"><b>Testversion</b><p class="mut">Bitte nur mit dem Zugangscode der Testgruppe registrieren. Für andere ist nur dein Name, deine Klasse und dein Wohnort (Stadtteil) sichtbar.</p></div>
      <form class="f" id="reg">
        <label>Zugangscode<input id="r-code" autocomplete="off" required></label>
        <label>Vorname und erster Buchstabe des Nachnamens<input id="r-name" maxlength="40" placeholder="z. B. Lea K." required></label>
        <label>Klasse<input id="r-kl" maxlength="12" placeholder="z. B. BÜ 25a" required></label>
        ${placeField('r-place', '', 'Wohnort / Stadtteil', ' required').replace('<select id="r-place" required>', '<select id="r-place" required><option value="">bitte wählen</option>')}
        <label class="chk"><input type="checkbox" id="r-u18"> Ich bin unter 18</label>
        <button class="pri" type="submit" id="r-go">Los geht's</button>
      </form></main></div>`;
    $('#reg').addEventListener('submit', async e => {
      e.preventDefault(); const b = $('#r-go'); b.disabled = true;
      try {
        if (!PLACES[$('#r-place').value]) throw new Error('Bitte einen Wohnort auswählen.');
        const j = await call('register', Object.assign({ code: $('#r-code').value, name: $('#r-name').value, klasse: $('#r-kl').value, u18: $('#r-u18').checked }, withCoords($('#r-place').value)));
        token = j.token; LS.set('jdbk_token', token); await refresh(); toast('Willkommen bei JDBK fährt mit!');
      } catch (err) { toast(err.message, true); b.disabled = false; }
    });
  }

  // ---------- Rahmen ----------
  function render() {
    if (location.hash === '#lehrkraft') return renderAdmin();
    if (!token) return renderRegister();
    if (!S) return;
    const active = document.activeElement, keep = active && active.id ? { id: active.id, v: active.value } : null;
    const view = (V[UI.tab] || V.start)();
    const ini = S.me.name.split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase();
    $('#root').innerHTML = `<div class="app"><header class="top"><div><b>JDBK fährt mit</b><small>Testversion</small></div><button class="av" data-tab="profil" aria-label="Profil">${esc(ini)}</button></header>
      <main>${view}</main>
      <nav class="bn">${Object.keys(TABN).map(k => `<button data-tab="${k}" class="${UI.tab === k ? 'on' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>${TABN[k]}${(k === 'chat' && unread() && UI.tab !== 'chat') || (k === 'kosten' && openBills().length) || (k === 'start' && S.bookings.some(b => b.driverId === S.me.id && b.status === 'angefragt') && UI.tab !== 'start') ? '<span class="dot"></span>' : ''}</button>`).join('')}</nav></div>`;
    if (keep) { const e = document.getElementById(keep.id); if (e && 'value' in e) { e.value = keep.v; e.focus(); } }
  }

  // ---------- Lehrkraft-Bereich ----------
  async function renderAdmin() {
    const code = sessionStorage.getItem('jdbk_admin');
    if (!code) {
      $('#root').innerHTML = `<div class="hero"><h1>Lehrkraft-Bereich</h1><p>JDBK fährt mit · Testversion</p></div><div class="adm"><form class="f" id="ad" style="max-width:420px"><label>Code für den Lehrkraft-Bereich<input id="ad-code" type="password" autocomplete="off" required></label><button class="pri">Öffnen</button><a href="#">Zur Schüler-App</a></form></div>`;
      $('#ad').addEventListener('submit', e => { e.preventDefault(); try { sessionStorage.setItem('jdbk_admin', $('#ad-code').value); } catch (x) { } renderAdmin(); });
      return;
    }
    try { UI.admin = await fetch(API, { method: 'POST', body: JSON.stringify({ action: 'admin', op: 'state', code }) }).then(r => r.json()); }
    catch (e) { UI.admin = { ok: false, error: e.message }; }
    const A = UI.admin;
    if (!A.ok) { sessionStorage.removeItem('jdbk_admin'); toast(A.error, true); return renderAdmin(); }
    const s = A.stats, mx = Math.max(1, ...s.months.map(m => m.co2));
    const wait = A.users.filter(u => u.status === 'wartet');
    const bt = Math.max(1, s.billsTotal), pct = k => Math.round((s.bills[k] || 0) / bt * 100);
    $('#root').innerHTML = `<div class="hero"><h1>Lehrkraft-Bereich</h1><p>JDBK fährt mit · Stand ${dmy(A.today)} · <a href="#" style="color:#fff">zur Schüler-App</a></p></div><div class="adm">
      <div class="kpi"><div><b>${s.users}</b><span>aktive Nutzer*innen</span></div><div><b>${s.groups}</b><span>feste Fahrgemeinschaften</span></div><div><b>${s.rides7}</b><span>Mitfahrten in 7 Tagen · ${s.km7} km geteilt</span></div><div class="hi"><b>${s.co2_7} kg</b><span>CO₂ in 7 Tagen eingespart</span></div></div>
      <div class="cols">
      <div class="panel"><h3>Freigaben (unter 18)</h3><p class="mut">Erst freigeben, wenn das Einverständnis der Eltern vorliegt.</p>${wait.map(u => `<div class="li"><span><b>${esc(u.name)}</b> ${esc(u.klasse)}<br><span class="mut">seit ${dmy(u.created)}</span></span><span class="acts" style="margin:0"><button class="pri" data-ad="user" data-id="${u.id}" data-s="aktiv">Freigeben</button><button class="ghost" data-ad="user" data-id="${u.id}" data-s="gesperrt">Ablehnen</button></span></div>`).join('') || '<p class="mut">Keine offenen Freigaben.</p>'}</div>
      <div class="panel"><h3>Meldungen (vertraulich)</h3><p class="mut">Aus „Gab ein Problem“ nach Fahrten. Wer gemeldet hat, wird nicht angezeigt.</p>${A.reports.map(r => `<div class="li"><span><b>${esc(r.about)}</b> · Fahrt am ${dmy(r.date)}<br><span class="mut">${esc(r.text || 'ohne Text')}</span></span>${r.status === 'neu' ? `<span class="acts" style="margin:0"><button class="pri" data-ad="rep" data-id="${r.id}" data-s="gespraech">Gespräch vereinbart</button><button class="ghost" data-ad="rep" data-id="${r.id}" data-s="erledigt">Erledigt</button></span>` : `<span class="tag ${r.status === 'erledigt' ? 'ok' : 'pend'}">${r.status === 'erledigt' ? 'erledigt' : 'Gespräch vereinbart'}</span>`}</div>`).join('') || '<p class="mut">Keine Meldungen.</p>'}</div>
      <div class="panel"><h3>CO₂ eingespart pro Monat</h3>${s.months.map(m => `<div class="bar"><span>${monthName(m.month)}</span><i style="width:${m.co2 / mx * 100}%"></i><em>${m.co2} kg</em></div>`).join('') || '<p class="mut">Noch keine Fahrten.</p>'}<p class="note">Geschätzt: geteilte km × 0,14 kg CO₂.</p></div>
      <div class="panel"><h3>Abrechnungen (anonym)</h3><p class="mut">Abgeschlossene Monate, ohne Namen und Beträge.</p>${s.billsTotal ? ['bestätigt', 'gemeldet', 'offen', 'unklar'].map(k => `<div class="bar"><span>${k}</span><i style="width:${pct(k)}%"></i><em>${pct(k)} %</em></div>`).join('') : '<p class="mut">Noch keine abgeschlossenen Monate.</p>'}<p class="mut">${s.over30} Abrechnung${s.over30 === 1 ? '' : 'en'} länger als 30 Tage offen.</p></div>
      </div>
      <div class="panel" style="margin-top:18px"><h3>Nutzer*innen (${A.users.length})</h3>${A.users.map(u => `<div class="li"><span><b>${esc(u.name)}</b> ${esc(u.klasse)} · ${esc(u.place)}${u.u18 ? ' · unter 18' : ''}</span><span class="acts" style="margin:0"><span class="tag ${u.status === 'aktiv' ? 'ok' : 'warn'}">${u.status}</span>${u.status === 'gesperrt' ? `<button data-ad="user" data-id="${u.id}" data-s="aktiv">Entsperren</button>` : `<button class="ghost" data-ad="user" data-id="${u.id}" data-s="gesperrt">Sperren</button>`}</span></div>`).join('')}</div>
      <p class="note">Testversion. Die Daten liegen in einer Google-Tabelle im Konto des Betreibers.</p></div>`;
  }

  // ---------- Ereignisse ----------
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.ad) {
      const code = sessionStorage.getItem('jdbk_admin');
      b.disabled = true;
      const j = await fetch(API, { method: 'POST', body: JSON.stringify({ action: 'admin', code, op: b.dataset.ad === 'user' ? 'user_status' : 'report_status', id: b.dataset.id, status: b.dataset.s }) }).then(r => r.json()).catch(x => ({ ok: false, error: x.message }));
      if (!j.ok) toast(j.error, true); else toast('Gespeichert');
      return renderAdmin();
    }
    if (b.dataset.tab) { UI.tab = b.dataset.tab; UI.chat = null; render(); window.scrollTo(0, 0); return; }
    const a = b.dataset.act, id = b.dataset.id; if (!a) return;
    if (a === 'pfsearch') { placeSearch(b.dataset.for); return; }
    if (a === 'pfpick') { placePick(b.dataset.for, b.dataset.name, +b.dataset.lat, +b.dataset.lon); return; }
    if (a === 'saveplace') { const v = $('#p-place').value; if (PLACES[v]) act('profile_place', withCoords(v), 'Wohnort gespeichert'); return; }
    if (a === 'dir') { UI.q.dir = id; UI.q.time = id === 'hin' ? '07:45' : '15:30'; render(); }
    else if (a === 'book') act('book', { offerId: id, day: UI.q.day, dir: UI.q.dir }, 'Anfrage gesendet');
    else if (a === 'answer') act('booking_answer', { id, accept: !!b.dataset.ok }, b.dataset.ok ? 'Angenommen' : 'Abgelehnt');
    else if (a === 'chat') { UI.tab = 'chat'; UI.chat = id; render(); window.scrollTo(0, document.body.scrollHeight); }
    else if (a === 'chatback') { UI.chat = null; render(); }
    else if (a === 'send') { const t = $('#msg').value.trim(); if (t) { await act('msg_send', { to: UI.chat, text: t }); window.scrollTo(0, document.body.scrollHeight); } }
    else if (a === 'chip') { await act('msg_send', { to: UI.chat, text: b.textContent }); window.scrollTo(0, document.body.scrollHeight); }
    else if (a === 'cancelopen') { UI.cancelOpen = id; render(); }
    else if (a === 'cancelback') { UI.cancelOpen = null; render(); }
    else if (a === 'cancel') { UI.cancelOpen = null; act('booking_cancel_date', { id, date: b.dataset.d }, 'Termin abgesagt'); }
    else if (a === 'end') { if (b.dataset.sure) act('booking_end', { id }, 'Erledigt'); else { b.dataset.sure = '1'; b.textContent = 'Wirklich? Nochmal tippen'; b.classList.remove('ghost'); } }
    else if (a === 'dday') { const d = UI.draft; d.days = d.days.indexOf(id) >= 0 ? d.days.filter(x => x !== id) : DAYS.filter(x => x === id || d.days.indexOf(x) >= 0); render(); }
    else if (a === 'offer') { const d = UI.draft; if (!d.hin && !d.rueck) { toast('Bitte Hin- oder Rückfahrt einschalten.'); return; } const days = d.days.filter(x => (UI.dayOk || DAYS).indexOf(x) >= 0); if (!days.length) { toast('Bitte mindestens einen Wochentag wählen.'); return; } act('offer_create', Object.assign({}, d, { days }, withCoords(d.place)), 'Angebot veröffentlicht').then(ok => { if (ok) { UI.draft = null; render(); } }); }
    else if (a === 'offerend') { if (b.dataset.sure) act('offer_end', { id }, 'Angebot beendet'); else { b.dataset.sure = '1'; b.textContent = 'Wirklich beenden? Nochmal tippen'; } }
    else if (a === 'pay') act('bill_set', { key: id, status: 'gemeldet', via: b.dataset.via }, 'Als bezahlt gemeldet');
    else if (a === 'rcv') act('bill_set', { key: id, status: 'bestätigt' }, 'Erhalt bestätigt');
    else if (a === 'norcv') act('bill_set', { key: id, status: 'unklar' }, 'Gemeldet – bitte klärt es im Chat');
    else if (a === 'fb') act('feedback', { bookingId: b.dataset.b, date: b.dataset.d, kind: b.dataset.k }, 'Danke für dein Feedback');
    else if (a === 'fbprob') { UI.fbOpen = id; render(); }
    else if (a === 'fbback') { UI.fbOpen = null; render(); }
    else if (a === 'fbsend') { UI.fbOpen = null; act('feedback', { bookingId: b.dataset.b, date: b.dataset.d, kind: 'problem', text: ($('#fb-text') || {}).value || '' }, 'Vertraulich an die Schule gesendet'); }
    else if (a === 'logout') { if (b.dataset.sure) { LS.del('jdbk_token'); token = null; S = null; render(); } else { b.dataset.sure = '1'; b.textContent = 'Wirklich abmelden? Nochmal tippen'; } }
  });
  document.addEventListener('change', e => {
    const t = e.target, i = t.id;
    if (t.tagName === 'SELECT' && t.value === '__other') { const f = $('#' + i + '-finder'); if (f) { f.hidden = false; $('#' + i + '-q').focus(); } return; }
    if (i === 'q-from') { UI.q.from = t.value; render(); }
    else if (i === 'q-day') { UI.q.day = t.value; render(); }
    else if (i === 'q-time' && t.value) { UI.q.time = t.value; render(); }
    else if (i === 'd-place') UI.draft.place = t.value;
    else if (i === 'd-arr') UI.draft.arr = t.value;
    else if (i === 'd-back') UI.draft.back = t.value;
    else if (i === 'd-seats') UI.draft.seats = t.value;
    else if (i === 'd-free') UI.draft.free = t.checked;
    else if (i === 'd-hin' || i === 'd-rueck') { UI.draft[i.slice(2)] = t.checked; render(); }
    else if (i === 'd-maxdet') UI.draft.maxDet = t.value;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && /-q$/.test(e.target.id)) { e.preventDefault(); placeSearch(e.target.id.slice(0, -2)); return; }
    if (e.key === 'Enter' && e.target.id === 'msg') { e.preventDefault(); const s = document.querySelector('[data-act="send"]'); if (s) s.click(); } });
  window.addEventListener('hashchange', () => { location.hash === '#lehrkraft' ? renderAdmin() : (token && !S ? boot() : render()); });

  // Alle 20 Sekunden aktualisieren, solange die Seite offen ist und niemand tippt.
  setInterval(() => {
    if (!token || !S || document.hidden || UI.busy || location.hash === '#lehrkraft') return;
    const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
    call('state').then(j => { absorb(j); render(); }).catch(() => { });
  }, 20000);

  async function boot() {
    if (!API || API.indexOf('__') === 0) { $('#root').innerHTML = '<div class="hero"><h1>JDBK fährt mit</h1><p>Backend ist noch nicht eingerichtet.</p></div>'; return; }
    if (location.hash === '#lehrkraft') return renderAdmin();
    if (!token) return renderRegister();
    try { await refresh(); }
    catch (e) {
      if (/Nicht angemeldet/.test(e.message)) { LS.del('jdbk_token'); token = null; return renderRegister(); }
      $('#root').innerHTML = `<div class="hero"><h1>JDBK fährt mit</h1><p>Verbindung fehlgeschlagen: ${esc(e.message)}</p></div><div class="adm"><button class="pri" onclick="location.reload()">Neu laden</button></div>`;
    }
  }
  boot();
})();
