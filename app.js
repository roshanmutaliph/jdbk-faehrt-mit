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
  const UI = { tab: 'start', chat: null, q: null, draft: null, fbOpen: null, cancelOpen: null, busy: false, admin: null, pinfo: null, calMenu: null };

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
    <div class="card soft" id="${id}-finder" hidden><b>Anderen Ort suchen</b><p class="mut">${id === 'd-stop' ? 'Treffpunkt eintippen, z. B. „Bahnhof Pulheim“ oder „Rewe Brauweiler“.' : 'Ort oder Stadtteil eintippen, z. B. „Brauweiler“ oder „Köln-Heimersdorf“. Gespeichert wird nur die ungefähre Lage (ca. 1 km).'}</p>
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
      const stop = id === 'd-stop', f = stop ? 1000 : 100;
      list.forEach(r => {
        const lat = Math.round(+r.lat * f) / f, lon = Math.round(+r.lon * f) / f;
        // Haltepunkte behalten ihren Namen (z. B. „Bahnhof Pulheim“), Wohnorte nur den Stadtteil
        const base = placeName(r), name = (stop && r.name && base.indexOf(r.name) < 0 ? r.name + ', ' + base : base).slice(0, 48);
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
  // ---------- App auf den Startbildschirm ----------
  // iPhone: Safari löscht den Zugang nach einigen Tagen ohne Nutzung – als App auf dem Home-Bildschirm nicht.
  const UA = navigator.userAgent || '';
  const IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1), ANDROID = /Android/.test(UA);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S) render(); });
  window.addEventListener('appinstalled', () => { installEvt = null; LS.set('jdbk_inst', 'done'); toast('App installiert – du findest sie jetzt auf deinem Startbildschirm.'); if (S) render(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  function installCard(always) {
    if (standalone() || (!IOS && !ANDROID && !installEvt)) return '';
    if (!always && LS.get('jdbk_inst')) return '';
    const steps = IOS
      ? `<ol class="isteps"><li>Unten auf das Teilen-Symbol tippen <span class="ico" aria-hidden="true">⬆︎</span> (Quadrat mit Pfeil nach oben; auf dem iPad oben rechts).</li><li>Nach unten scrollen und <b>„Zum Home-Bildschirm“</b> wählen.</li><li>Oben rechts auf <b>„Hinzufügen“</b> tippen.</li></ol><p class="mut">Danach die App immer über das neue Symbol auf dem Home-Bildschirm öffnen. Im Safari löscht das iPhone deinen Zugang sonst, wenn du die App ein paar Tage nicht nutzt – z. B. in den Ferien.</p>`
      : installEvt ? `<p class="mut">Ein Tipp genügt – danach findest du „JDBK fährt mit“ wie eine normale App auf deinem Startbildschirm.</p>`
      : `<ol class="isteps"><li>Oben rechts auf das Menü <span class="ico" aria-hidden="true">⋮</span> tippen.</li><li><b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> wählen.</li><li>Mit <b>„Installieren“</b> bzw. <b>„Hinzufügen“</b> bestätigen.</li></ol><p class="mut">Danach die App über das neue Symbol öffnen. So bleibt dein Zugang sicher gespeichert.</p>`;
    return `<div class="card install"><div class="row"><b>${IOS ? 'Als App auf den Home-Bildschirm legen' : 'Als App auf dem Handy installieren'}</b><img src="icons/icon-192.png" alt="" width="40" height="40"></div>${steps}
      <div class="acts">${installEvt ? '<button class="pri" data-act="install">App installieren</button>' : '<button class="pri" data-act="insthide" data-id="done">Erledigt</button>'}${always ? '' : '<button class="ghost" data-act="insthide" data-id="later">Später</button>'}</div></div>`;
  }
  const unreadNotes = () => (S.notes || []).filter(n => !n.read).length;
  const lessonOpts = (dir, sel) => LESSONS.map(l => `<option value="${l[0]}"${+sel === l[0] ? ' selected' : ''}>${l[0]}. Std. · ${dir === 'hin' ? l[1] : l[2]}</option>`).join('');
  const offerWhen = o => [o.arr ? 'Hinweg ' + lessonText('hin', arrL(o)) : '', o.back ? 'Rückweg ' + lessonText('rueck', backL(o)) : ''].filter(Boolean).join(' · ');
  const offerRoute = o => o.route === 'fest' ? 'feste Route · Haltepunkte: ' + o.stops.map(esc).join(', ') + (o.auto ? ' · bestätigt automatisch' : '') : 'holt zu Hause ab (Umweg bis ' + o.maxDet + ' Min.)';
  const routeNames = o => [o.place, 'SCHOOL'].concat(o.stops || []);
  // „So entsteht der Preis“: Aufschlüsselung zum Antippen
  function priceBox(m, key, price, freeName) {
    const p = price == null ? m.price : price;
    const head = `<span class="price"><b>${p ? money(p) + ' pro Fahrt' : 'kostenlos'}</b><button class="link" data-act="pinfo" data-id="${key}" aria-expanded="${UI.pinfo === key}">So entsteht der Preis</button></span>`;
    if (UI.pinfo !== key) return head;
    let r = '';
    if (!p && freeName !== undefined) r = `<p class="mut">${esc(freeName)} nimmt kostenlos mit.</p>`;
    else {
      if (!m.fixed) r += `<div class="pl"><span>Umweg für die fahrende Person: ${km1(m.det)} km × ${money(CFG.ppd)}</span><b>${money(m.pDet)}</b></div>`;
      r += `<div class="pl"><span>Gemeinsame Strecke${m.fixed ? ' ab Haltepunkt' : ''}: ${km1(m.shared)} km × ${money(CFG.ppk)}</span><b>${money(m.pShared)}</b></div>`;
      r += `<div class="pl sum"><span>Summe</span><b>${money(m.want)}</b></div>`;
      if (m.capped) r += `<p class="mut">Obergrenze: Alle Mitfahrenden zusammen zahlen höchstens ${money(CFG.cap)} pro gefahrenem km. Bei ${m.riders} Mitfahrenden sind das für dich höchstens ${money(m.capPer)}.</p>`;
      r += `<p class="mut">Abgerundet auf 10 Cent. Kein Gewinn: Der Betrag deckt nur Sprit und Verschleiß. ${m.real ? '' : 'Strecke geschätzt, wird genauer, sobald die Straßenroute berechnet ist.'}</p>`;
    }
    return head + `<div class="pbox">${r}</div>`;
  }
  // Ablauf der Fahrt als Zeitleiste: Start – Abholung – Schule (Rückweg umgekehrt)
  function routeStrip(o, m, dir, riderName) {
    const startN = esc(o.place), at = (m.fixed ? 'Haltepunkt ' : '') + esc(m.at);
    const pts = dir === 'hin'
      ? [[m.homeT, 'Abfahrt ' + startN], [m.pick, (m.fixed ? 'Einstieg ' : 'Abholung ') + esc(riderName) + ' · ' + at + (m.detMin ? ` <span class="mut">(+${m.detMin} Min. Umweg)</span>` : '')], [m.schoolT, 'Ankunft Schule']]
      : [[m.schoolT, 'Abfahrt Schule'], [m.pick, (m.fixed ? 'Ausstieg ' : 'Absetzen ') + esc(riderName) + ' · ' + at + (m.detMin ? ` <span class="mut">(+${m.detMin} Min. Umweg)</span>` : '')], [m.homeT, 'Ankunft ' + startN]];
    return `<ol class="strip">${pts.map((x, i) => `<li class="${i === 1 ? 'mid' : ''}"><time>${x[0]}</time><span>${x[1]}</span></li>`).join('')}</ol>`;
  }

  // ---------- Ansichten ----------
  const V = {};
  V.start = function () {
    const me = S.me, t = S.today;
    const asR = S.bookings.filter(b => b.riderId === me.id && (b.status === 'angefragt' || b.status === 'bestätigt'));
    const asD = S.bookings.filter(b => b.driverId === me.id && b.status === 'bestätigt');
    const req = S.bookings.filter(b => b.driverId === me.id && b.status === 'angefragt');
    const late = S.bills.filter(x => x.rider === me.id && x.closed && x.status === 'offen' && x.daysOpen > 7);
    let h = `<h2>Hallo ${esc(me.name.split(' ')[0])}</h2>${bdgs(me.badges)}` + installCard(false);
    if (me.status === 'wartet') h += `<div class="card soft"><b>Warte auf Freigabe</b><p class="mut">Du bist unter 18. Sobald die Schule das Einverständnis deiner Eltern freigegeben hat, kannst du Fahrten anfragen. Suchen kannst du schon jetzt.</p></div>`;
    late.forEach(x => h += `<div class="card bill offen"><b>Erinnerung</b><p class="mut">Deine Abrechnung ${monthName(x.month)} an ${esc(U(x.driver).name)} (${money(x.amount)}) ist seit ${x.daysOpen} Tagen offen.</p><div class="acts"><button class="pri" data-tab="kosten">Zur Abrechnung</button></div></div>`);
    S.feedback.forEach(f => {
      const n = esc(U(f.about).name);
      h += UI.fbOpen === f.bookingId + f.date
        ? `<div class="card"><b>Was war das Problem?</b><p class="mut">Geht vertraulich an die Ansprechperson der Schule. ${n} sieht nicht, dass du es warst.</p><div class="f"><textarea id="fb-text" maxlength="300" placeholder="Kurz beschreiben (freiwillig)"></textarea></div><div class="acts"><button class="pri" data-act="fbsend" data-b="${f.bookingId}" data-d="${f.date}">Vertraulich senden</button><button class="ghost" data-act="fbback">Abbrechen</button></div></div>`
        : `<div class="card"><b>Wie war die Fahrt mit ${n} am ${dmy(f.date)}?</b><p class="mut">Freiwillig, ein Tipp genügt.</p><div class="chips"><button data-act="fb" data-k="gut" data-b="${f.bookingId}" data-d="${f.date}">Alles gut</button><button data-act="fb" data-k="puenktlich" data-b="${f.bookingId}" data-d="${f.date}">War pünktlich</button><button data-act="fbprob" data-id="${f.bookingId + f.date}">Gab ein Problem</button></div></div>`;
    });
    if (req.length) {
      h += `<h3>Anfragen an dich</h3>` + req.map(b => {
        const r = U(b.riderId), o = offer(b.offerId);
        if (!o) return '';
        loadRoutes(routeNames(o).concat([r.place]));
        const m = quote(o, r.place, b.dir, S.taken[o.id + '|' + b.day + '|' + b.dir] || 0);
        if (!m) return '';
        return `<div class="card req"><div class="row"><b>${esc(r.name)} <span class="mut">${esc(r.klasse)}</span></b><span class="tag pend">angefragt</span></div>${bdgs(r.badges)}
          <p class="mut">jeden ${DAYN[b.day]} · ${dirN(b.dir)} ${lessonText(b.dir, b.dir === 'hin' ? arrL(o) : backL(o))}</p>
          <div class="facts"><div><span>Preis</span>${priceBox(m, 'r' + b.id, b.price, o.free ? 'Du' : undefined)}</div><div><span>${b.dir === 'hin' ? 'Deine Abfahrt' : 'Deine Ankunft zu Hause'}</span><b>${m.homeT}</b></div>
          <div><span>${b.dir === 'hin' ? 'Abholort' : 'Absetzort'} · ${m.pick}</span><b>${m.fixed ? 'Haltepunkt ' : ''}${esc(m.at)}</b></div><div><span>${b.dir === 'hin' ? 'Ankunft Schule' : 'Abfahrt Schule'}</span><b>${m.schoolT}</b></div></div>
          ${routeStrip(o, m, b.dir, r.name.split(' ')[0])}
          <div class="acts"><button data-act="chat" data-id="${b.riderId}">Nachricht</button><button class="pri" data-act="answer" data-id="${b.id}" data-ok="1">Akzeptieren</button><button class="danger" data-act="answer" data-id="${b.id}">Ablehnen</button></div></div>`;
      }).join('');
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
    const q = UI.q || (UI.q = { from: S.me.place, day: DAYS[Math.max(0, Math.min(4, new Date().getDay() - 1))], dir: 'hin', lesson: 1 });
    const res = [];
    const dayOffers = S.offers.filter(o => o.userId !== S.me.id && o.days.indexOf(q.day) >= 0);
    let names = [q.from]; dayOffers.forEach(o => names = names.concat(routeNames(o)));
    loadRoutes(names);
    dayOffers.forEach(o => {
      const gap = lessonGap(o, q.dir, q.lesson); if (gap < 0) return;
      const taken = S.taken[o.id + '|' + q.day + '|' + q.dir] || 0;
      const m = quote(o, q.from, q.dir, taken); if (!m || !m.fits) return;
      res.push(Object.assign(m, { o, taken, gap, full: taken >= o.seats, score: m.detMin * 2 + m.stopKm * 3 + gap * 20 }));
    });
    res.sort((a, b) => a.full - b.full || a.score - b.score);
    const l = lessonOf(q.lesson);
    let h = `<h2>Mitfahrt suchen</h2><div class="f">
      ${placeField('q-from', q.from, 'Startort')}
      <div class="seg"><button data-act="dir" data-id="hin" class="${q.dir === 'hin' ? 'on' : ''}">Hinweg zur Schule</button><button data-act="dir" data-id="rueck" class="${q.dir === 'rueck' ? 'on' : ''}">Rückweg nach Hause</button></div>
      <div class="f2"><label>Tag<select id="q-day">${DAYS.map(d => `<option value="${d}"${d === q.day ? ' selected' : ''}>${DAYN[d]}</option>`).join('')}</select></label>
      <label>${q.dir === 'hin' ? 'Mein Unterricht beginnt' : 'Mein Unterricht endet'}<select id="q-lesson">${lessonOpts(q.dir, q.lesson)}</select></label></div></div>
      <p class="mut">${res.length} passende Fahrt${res.length === 1 ? '' : 'en'} für ${DAYN[q.day]}, ${q.dir === 'hin' ? 'Ankunft vor ' + q.lesson + '. Std. (' + l[1] + ')' : 'Abfahrt nach ' + q.lesson + '. Std. (' + l[2] + ')'}${routing ? ' · Straßenrouten werden berechnet …' : ''}</p>`;
    h += res.map((m, i) => {
      const d = U(m.o.userId);
      const mineB = S.bookings.find(b => b.offerId === m.o.id && b.riderId === S.me.id && b.day === q.day && b.dir === q.dir && (b.status === 'angefragt' || b.status === 'bestätigt'));
      const btn = mineB ? `<button disabled>${mineB.status === 'bestätigt' ? 'bestätigt' : 'angefragt'}</button>` : m.full ? '<button disabled>voll</button>' : S.me.status !== 'aktiv' ? '<button disabled>erst nach Freigabe</button>' : `<button class="pri" data-act="book" data-id="${m.o.id}">${m.o.route === 'fest' && m.o.auto ? 'Mitfahren' : 'Anfragen'}</button>`;
      const when = q.dir === 'hin' ? lessonText('hin', arrL(m.o)) : lessonText('rueck', backL(m.o));
      const where = m.fixed ? `Einstieg am Haltepunkt <b>${esc(m.at)}</b> (ca. ${km1(m.stopKm)} km von ${esc(q.from)})` : `${q.dir === 'hin' ? 'Abholung' : 'Absetzen'} in ${esc(q.from)} · Umweg für ${esc(d.name.split(' ')[0])}: +${m.detMin} Min.`;
      return `<div class="card"><div class="row"><b>${esc(d.name)} <span class="mut" style="font-weight:600">${esc(d.klasse)}</span></b>${i === 0 && !m.full ? '<span class="tag pend">beste Wahl</span>' : ''}${m.fixed ? '<span class="tag">feste Route</span>' : ''}</div>${bdgs(d.badges)}
        <p class="mut">${q.dir === 'hin' ? 'Ankunft' : 'Abfahrt'} ${when}${m.gap ? ` · <span style="color:var(--warn)">${q.dir === 'hin' ? 'eine Stunde früher da' : 'fährt eine Stunde später'}</span>` : ''} · ca. ${m.pick} ${q.dir === 'hin' ? 'Abfahrt bei dir' : 'Ankunft bei dir'}</p>
        <p class="mut">${where} · fährt ab ${esc(m.o.place)}${m.real ? '' : ' · geschätzt'} · ${m.o.seats - m.taken} von ${m.o.seats} Plätzen frei${m.o.route === 'fest' && m.o.auto ? ' · sofort bestätigt' : ''}</p>
        <div style="margin:6px 0">${priceBox(m, 's' + m.o.id + q.dir, null, m.o.free ? d.name.split(' ')[0] : undefined)}</div>
        <div class="acts">${btn}<button class="ghost" data-act="chat" data-id="${m.o.userId}">Frage stellen</button></div></div>`;
    }).join('') || `<div class="empty">Gerade keine passende Fahrt. Speichere die Suche als Suchauftrag – du bekommst einen Hinweis, sobald jemand Passendes anbietet.</div>`;
    const rd = q.rdays || (q.rdays = [q.day]);
    h += `<div class="card soft"><b>Als Suchauftrag speichern</b><p class="mut">Du bekommst einen Hinweis in der App, sobald jemand eine passende Fahrt anbietet (${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}, ${q.dir === 'hin' ? 'vor' : 'nach'} der ${q.lesson}. Std., ab ${esc(q.from)}).</p><p style="font-size:14px;font-weight:600;margin:8px 0 4px">An welchen Tagen hast du Unterricht?</p><div class="days">${DAYS.map(x => `<button data-act="rday" data-id="${x}" class="${rd.indexOf(x) >= 0 ? 'on' : ''}" aria-pressed="${rd.indexOf(x) >= 0}">${x}</button>`).join('')}</div><p class="days-key">Grün: Schultag · Rot: kein Unterricht</p><div class="acts"><button class="pri" data-act="reqsave"${rd.length ? '' : ' disabled'}>Suchauftrag speichern</button></div></div>`;
    if ((S.requests || []).length) h += `<h3>Deine Suchaufträge</h3>` + S.requests.map(r => `<div class="card"><div class="row"><b>${r.dir === 'hin' ? 'Hinweg' : 'Rückweg'} ${lessonText(r.dir, r.lesson)}</b><span class="tag">${r.days.length === 5 ? 'Mo–Fr' : r.days.join(', ')}</span></div><p class="mut">ab ${esc(r.place)} · gespeichert am ${dmy(r.created.slice(0, 10))}</p><div class="acts"><button data-act="reqshow" data-id="${r.id}">Jetzt suchen</button><button class="ghost" data-act="reqend" data-id="${r.id}">Löschen</button></div></div>`).join('');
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
    const d = UI.draft || (UI.draft = { place: me.place, days: DAYS.slice(), hin: busyH.length < 5, rueck: busyR.length < 5, arrL: 1, backL: 8, seats: '3', free: false, maxDet: '10', route: 'flex', stops: [], auto: false });
    const blocked = x => (d.hin && busyH.indexOf(x) >= 0) || (d.rueck && busyR.indexOf(x) >= 0);
    UI.dayOk = DAYS.filter(x => !blocked(x)); // Auswahl bleibt erhalten, belegte Tage zählen nur nicht mit
    const why = x => busyH.indexOf(x) >= 0 && busyR.indexOf(x) >= 0 ? 'Hin- und Rückfahrt schon angeboten' : busyH.indexOf(x) >= 0 ? 'Hinfahrt schon angeboten' : 'Rückfahrt schon angeboten';
    const trip = (k, label, sub, tid, val, tlabel) => `<div class="trip${d[k] ? ' on' : ''}">
        <label class="trip-h"><span><span class="trip-t">${label}</span><span class="trip-s">${sub}</span></span><input type="checkbox" class="sw" id="d-${k}"${d[k] ? ' checked' : ''} aria-label="${label} anbieten"></label>
        ${d[k] ? `<label class="trip-time">${tlabel}<select id="${tid}">${lessonOpts(k === 'hin' ? 'hin' : 'rueck', val)}</select></label>` : `<p class="trip-off">Keine ${label} – zum Anbieten einschalten</p>`}
      </div>`;
    if (fullDays.length === 5) h += `<div class="card soft"><b>Alle Schultage sind belegt</b><p class="mut">Du bietest schon an jedem Tag eine Hin- und eine Rückfahrt an. Wenn du Zeiten ändern willst, beende erst das passende Angebot unten.</p></div>`;
    else h += `<div class="f">
      ${placeField('d-place', d.place, 'Startort')}
      <div><p style="font-size:14px;font-weight:600;margin:0 0 6px">Welche Fahrten bietest du an?</p>
      <div class="trips">${trip('hin', 'Hinfahrt', 'zur Schule', 'd-arr', d.arrL, 'Ankunft vor Beginn der')}${trip('rueck', 'Rückfahrt', 'nach Hause', 'd-back', d.backL, 'Abfahrt nach Ende der')}</div>
      ${!d.hin && !d.rueck ? '<p class="trip-warn">Bitte mindestens eine Fahrt einschalten.</p>' : ''}</div>
      <div><p style="font-size:14px;font-weight:600;margin:0 0 4px">Wochentage</p><div class="days">${DAYS.map(x => blocked(x) ? `<button class="busy" disabled title="${DAYN[x]}: ${why(x)}">${x}</button>` : `<button data-act="dday" data-id="${x}" class="${d.days.indexOf(x) >= 0 ? 'on' : ''}" aria-pressed="${d.days.indexOf(x) >= 0}">${x}</button>`).join('')}</div><p class="days-key">Grün: Ich fahre zur Schule · Rot: kein Schultag${DAYS.some(blocked) ? ' · Grau: schon angeboten' : ''}</p></div>
      <p class="note">Pro Tag kannst du eine Hin- und eine Rückfahrt anbieten. Für andere Zeiten an einem belegten Tag beende erst das alte Angebot.</p>
      <div class="f2"><label>Freie Plätze<select id="d-seats">${[1, 2, 3, 4].map(n => `<option${String(n) === d.seats ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="chk" style="align-self:end;min-height:44px"><input type="checkbox" id="d-free"${d.free ? ' checked' : ''}> kostenlos mitnehmen</label></div>
      <div><p style="font-size:14px;font-weight:600;margin:0 0 6px">Wie nimmst du mit?</p>
      <div class="seg"><button data-act="droute" data-id="flex" class="${d.route === 'flex' ? 'on' : ''}">Ich hole zu Hause ab</button><button data-act="droute" data-id="fest" class="${d.route === 'fest' ? 'on' : ''}">Feste Route mit Haltepunkten</button></div></div>
      ${d.route === 'flex' ? `<label>Wie viel Umweg ist für dich okay?<select id="d-maxdet">${DETOURS.map(n => `<option value="${n}"${String(n) === String(d.maxDet) ? ' selected' : ''}>bis ${n} Minuten${n === 3 ? ' (nur direkt auf meinem Weg)' : ''}</option>`).join('')}</select></label>`
        : `<div class="card soft" style="margin:0"><b>Haltepunkte</b><p class="mut">Mitfahrende steigen an diesen Punkten ein und aus – du machst keinen Umweg. Angezeigt wird dein Angebot allen, die höchstens ${CFG.stopKm} km von einem Haltepunkt entfernt wohnen. Gut geeignet: Bahnhöfe, Bushaltestellen, Parkplätze.</p>
          ${d.stops.length ? `<ol class="stops">${d.stops.map((st, i) => `<li><span>${esc(st)}</span><button class="ghost" data-act="stoprm" data-id="${i}" aria-label="${esc(st)} entfernen">Entfernen</button></li>`).join('')}</ol>` : '<p class="trip-warn">Noch kein Haltepunkt.</p>'}
          ${d.stops.length < 6 ? placeField('d-stop', '', 'Haltepunkt hinzufügen').replace('<select id="d-stop">', '<select id="d-stop"><option value="">bitte wählen</option>') : ''}
          <label class="trip-h" style="margin-top:10px"><span><span class="trip-t" style="font-size:15px">Anfragen automatisch bestätigen</span><span class="trip-s">Wer an einem Haltepunkt einsteigt, ist sofort dabei. Du wirst trotzdem benachrichtigt.</span></span><input type="checkbox" class="sw" id="d-auto"${d.auto ? ' checked' : ''}></label></div>`}
      <button class="pri" data-act="offer">Angebot veröffentlichen</button>
      <p class="note">Der Preis pro Mitfahrt wird automatisch berechnet: Umweg-km × ${money(CFG.ppd)} plus gemeinsam gefahrene km × ${money(CFG.ppk)}. Alle Mitfahrenden zusammen zahlen höchstens ${money(CFG.cap)} pro gefahrenem km.</p></div>`;
    if (mine.length) h += `<h3>Deine Angebote</h3>` + mine.map(o => {
      const n = S.bookings.filter(b => b.offerId === o.id && b.status === 'bestätigt').length;
      return `<div class="card"><div class="row"><b>${o.days.join(', ')}</b><span class="tag">${o.arr && o.back ? 'Hin + Rück' : o.arr ? 'nur Hin' : 'nur Rück'}</span><span class="tag">${o.seats} Plätze</span></div><p class="mut">ab ${esc(o.place)} · ${offerWhen(o)}</p><p class="mut">${offerRoute(o)} · ${o.free ? 'kostenlos' : 'mit Kostenbeteiligung'} · ${n} feste Mitfahrt${n === 1 ? '' : 'en'}</p><div class="acts"><button class="ghost" data-act="offerend" data-id="${o.id}">Angebot beenden</button></div></div>`;
    }).join('');
    return h;
  };

  V.kalender = function () {
    const base = new Date(S.today + 'T12:00:00'); const wd = base.getDay() || 7;
    const ocx = (o, dir, date) => S.cancels.some(c => c.bookingId === 'o:' + o.id + ':' + dir && c.date === date);
    const menu = (key, items) => `<button class="dots" data-act="calmenu" data-id="${key}" aria-label="Aktionen" aria-expanded="${UI.calMenu === key}">⋯</button>${UI.calMenu === key ? `<div class="menu">${items.join('')}</div>` : ''}`;
    let h = '';
    [0, 7].forEach(off => {
      const mon = new Date(base); mon.setDate(base.getDate() - wd + 1 + off);
      h += `<h3>${off ? 'Nächste Woche' : 'Diese Woche'}</h3><div class="calw">`;
      DAYS.forEach((day, i) => {
        const dd = new Date(mon); dd.setDate(mon.getDate() + i); const date = ymd(dd), past = date < S.today;
        let items = '';
        ['hin', 'rueck'].forEach(dir => {
          S.offers.filter(o => o.userId === S.me.id && o.days.indexOf(day) >= 0 && (dir === 'hin' ? o.arr : o.back)).forEach(o => {
            const bs = S.bookings.filter(b => b.offerId === o.id && b.day === day && b.dir === dir);
            const conf = bs.filter(b => b.status === 'bestätigt' && (!b.start || b.start <= date) && !cancelled(b, date)), pend = bs.filter(b => b.status === 'angefragt');
            const cx = ocx(o, dir, date);
            const st = cx ? ['off', 'Abgesagt'] : conf.length ? ['ok', conf.length + ' Mitfahrende'] : pend.length ? ['pend', pend.length + (pend.length === 1 ? ' Anfrage offen' : ' Anfragen offen')] : ['wait', 'Wartet auf Anfragen'];
            const key = 'o' + o.id + dir + date;
            const acts = [];
            if (!past && !cx) acts.push(`<button data-act="ocancel" data-id="${o.id}" data-dir="${dir}" data-d="${date}">${conf.length ? 'Für diesen Tag absagen (alle werden benachrichtigt)' : 'An diesem Tag nicht fahren'}</button>`);
            if (pend.length) acts.push(`<button data-tab="start">Anfragen ansehen</button>`);
            acts.push(`<button data-tab="anbieten">Angebot ansehen</button>`);
            items += `<div class="ce me${cx || past ? ' dim' : ''}"><div class="row"><b>${dir === 'hin' ? '→ Schule' : '→ nach Hause'} · ${lessonText(dir, dir === 'hin' ? arrL(o) : backL(o))}</b>${menu(key, acts)}</div>
              <p>Du fährst${o.route === 'fest' ? ' (feste Route)' : ''}${conf.length ? ' · mit ' + conf.map(b => esc(U(b.riderId).name.split(' ')[0])).join(', ') : ''}</p><span class="st ${st[0]}">${st[1]}</span></div>`;
          });
          S.bookings.filter(b => b.riderId === S.me.id && b.day === day && b.dir === dir && (b.status === 'angefragt' || (b.status === 'bestätigt' && (!b.start || b.start <= date) && (!b.end || b.end >= date)))).forEach(b => {
            const o = offer(b.offerId), dr = U(b.driverId), cx = cancelled(b, date) || (o && ocx(o, dir, date));
            const st = cx ? ['off', 'Abgesagt'] : b.status === 'bestätigt' ? ['ok', 'Bestätigt'] : ['pend', 'Angefragt'];
            const key = 'b' + b.id + date, acts = [];
            if (b.status === 'bestätigt' && !past && !cx) acts.push(`<button data-act="cancel" data-id="${b.id}" data-d="${date}">Diesen Termin absagen</button>`);
            acts.push(`<button data-act="chat" data-id="${b.driverId}">Nachricht an ${esc(dr.name.split(' ')[0])}</button>`);
            if (b.status === 'angefragt') acts.push(`<button data-act="end" data-id="${b.id}">Anfrage zurückziehen</button>`);
            items += `<div class="ce${cx || past ? ' dim' : ''}"><div class="row"><b>${dir === 'hin' ? '→ Schule' : '→ nach Hause'}${o ? ' · ' + lessonText(dir, dir === 'hin' ? arrL(o) : backL(o)) : ''}</b>${menu(key, acts)}</div>
              <p>Mit ${esc(dr.name)} · ${dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${b.pick}</p><span class="st ${st[0]}">${st[1]}</span></div>`;
          });
        });
        h += `<div class="cday${date === S.today ? ' today' : ''}"><div class="cdh">${DAYN[day]} <span class="mut">${dmy(date)}</span></div>${items || '<p class="mut" style="margin:4px 0">Keine Fahrten</p>'}</div>`;
      });
      h += '</div>';
    });
    return `<h2>Kalender</h2>` + h + `<p class="note">Über „⋯“ an einer Fahrt kannst du einzelne Termine absagen oder Nachrichten schreiben.</p>`;
  };

  V.hinweise = function () {
    const ns = S.notes || [];
    if (unreadNotes()) setTimeout(() => call('notes_read').then(() => { (S.notes || []).forEach(n => n.read = true); }).catch(() => { }), 800);
    return `<h2>Hinweise</h2>` + (ns.map(n => `<div class="card note-i${n.read ? '' : ' new'}"><p style="margin:0 0 4px">${esc(n.text)}</p><div class="row"><span class="mut" style="font-size:13px">${dmy(n.ts.slice(0, 10))} ${n.ts.slice(11, 16)}</span>${n.tab && TABN[n.tab] ? `<button class="link" data-tab="${n.tab}">Zu „${TABN[n.tab]}“</button>` : ''}</div></div>`).join('') || '<div class="empty">Noch keine Hinweise. Hier erscheinen neue Anfragen, Zusagen, Absagen und passende Fahrten zu deinen Suchaufträgen.</div>');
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
    return h + `<p class="note">Preis pro Fahrt: Umweg-km × ${money(CFG.ppd)} plus gemeinsame km × ${money(CFG.ppk)}, alle Mitfahrenden zusammen höchstens ${money(CFG.cap)} pro gefahrenem km. Die Schule sieht nur anonyme Zahlen.</p>`;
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
      ${installCard(true)}
      <div class="card soft"><b>Testversion</b><p class="mut">Dein Zugang ist nur auf diesem Gerät gespeichert. Wenn du dich abmeldest, kommst du nicht mehr in dieses Konto zurück.</p><div class="acts"><button class="ghost" data-act="logout">Auf diesem Gerät abmelden</button></div></div>`;
  };

  // ---------- Registrierung ----------
  function renderRegister() {
    $('#root').innerHTML = `<div class="app"><div class="hero"><h1>JDBK fährt mit</h1><p>Gemeinsam zur Schule: Fahrgemeinschaften am Joseph-DuMont-Berufskolleg finden und planen.</p></div>
      <main style="padding-bottom:30px"><div class="card soft"><b>Testversion</b><p class="mut">Bitte nur mit dem Zugangscode der Testgruppe registrieren. Für andere ist nur dein Name, deine Klasse und dein Wohnort (Stadtteil) sichtbar.</p></div>
      <form class="f" id="reg">
        <label>Zugangscode<input id="r-code" autocomplete="off" required></label>
        <label>Vorname und erster Buchstabe des Nachnamens<input id="r-name" maxlength="40" placeholder="z. B. Lea K." required></label>
        <label>Klasse<input id="r-kl" maxlength="12" placeholder="z. B. BÜ25A" autocapitalize="characters" autocomplete="off" spellcheck="false" required></label>
        ${placeField('r-place', '', 'Wohnort / Stadtteil', ' required').replace('<select id="r-place" required>', '<select id="r-place" required><option value="">bitte wählen</option>')}
        <label class="chk"><input type="checkbox" id="r-u18"> Ich bin unter 18</label>
        <button class="pri" type="submit" id="r-go">Los geht's</button>
      </form></main></div>`;
    // Klasse einheitlich: nur Großbuchstaben, keine Leerzeichen (BÜ 25a → BÜ25A)
    const kl = $('#r-kl'), normKl = v => v.toUpperCase().replace(/\s+/g, '');
    kl.addEventListener('input', () => { const p = kl.selectionStart, n = normKl(kl.value); if (n !== kl.value) { const d = kl.value.length - n.length; kl.value = n; kl.setSelectionRange(Math.max(0, p - d), Math.max(0, p - d)); } });
    $('#reg').addEventListener('submit', async e => {
      e.preventDefault(); const b = $('#r-go'); b.disabled = true;
      try {
        if (!PLACES[$('#r-place').value]) throw new Error('Bitte einen Wohnort auswählen.');
        const j = await call('register', Object.assign({ code: $('#r-code').value, name: $('#r-name').value, klasse: normKl($('#r-kl').value), u18: $('#r-u18').checked }, withCoords($('#r-place').value)));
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
    $('#root').innerHTML = `<div class="app"><header class="top"><div><b>JDBK fährt mit</b><small>Testversion</small></div><span class="hd-r"><button class="bell${UI.tab === 'hinweise' ? ' on' : ''}" data-tab="hinweise" aria-label="Hinweise${unreadNotes() ? ' (' + unreadNotes() + ' neu)' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>${unreadNotes() ? `<span class="cnt">${unreadNotes()}</span>` : ''}</button><button class="av" data-tab="profil" aria-label="Profil">${esc(ini)}</button></span></header>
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
    if (b.dataset.tab) { UI.tab = b.dataset.tab; UI.chat = null; UI.calMenu = null; render(); window.scrollTo(0, 0); return; }
    const a = b.dataset.act, id = b.dataset.id; if (!a) return;
    if (a === 'pfsearch') { placeSearch(b.dataset.for); return; }
    if (a === 'pfpick') { placePick(b.dataset.for, b.dataset.name, +b.dataset.lat, +b.dataset.lon); return; }
    if (a === 'saveplace') { const v = $('#p-place').value; if (PLACES[v]) act('profile_place', withCoords(v), 'Wohnort gespeichert'); return; }
    if (a === 'dir') { UI.q.dir = id; UI.q.lesson = id === 'hin' ? 1 : 8; render(); }
    else if (a === 'book') { const o = offer(id); act('book', { offerId: id, day: UI.q.day, dir: UI.q.dir }, o && o.route === 'fest' && o.auto ? 'Du fährst mit – automatisch bestätigt' : 'Anfrage gesendet'); }
    else if (a === 'pinfo') { UI.pinfo = UI.pinfo === id ? null : id; render(); }
    else if (a === 'rday') { const q = UI.q; q.rdays = q.rdays.indexOf(id) >= 0 ? q.rdays.filter(x => x !== id) : DAYS.filter(x => x === id || q.rdays.indexOf(x) >= 0); render(); }
    else if (a === 'reqsave') { const q = UI.q; if (!q.rdays.length) { toast('Bitte mindestens einen Tag wählen.'); return; } act('request_create', Object.assign({ dir: q.dir, lesson: q.lesson, days: q.rdays }, withCoords(q.from)), 'Suchauftrag gespeichert'); }
    else if (a === 'reqend') act('request_end', { id }, 'Suchauftrag gelöscht');
    else if (a === 'reqshow') { const r = S.requests.find(x => x.id === id); if (r) { UI.q = { from: r.place, day: r.days.indexOf(UI.q.day) >= 0 ? UI.q.day : r.days[0], dir: r.dir, lesson: r.lesson, rdays: r.days.slice() }; render(); window.scrollTo(0, 0); } }
    else if (a === 'droute') { UI.draft.route = id; render(); }
    else if (a === 'stoprm') { UI.draft.stops.splice(+id, 1); render(); }
    else if (a === 'calmenu') { UI.calMenu = UI.calMenu === id ? null : id; render(); }
    else if (a === 'ocancel') { if (b.dataset.sure) { UI.calMenu = null; act('offer_cancel_date', { id, dir: b.dataset.dir, date: b.dataset.d }, 'Termin abgesagt'); } else { b.dataset.sure = '1'; b.textContent = 'Wirklich absagen? Nochmal tippen'; } }
    else if (a === 'answer') act('booking_answer', { id, accept: !!b.dataset.ok }, b.dataset.ok ? 'Angenommen' : 'Abgelehnt');
    else if (a === 'chat') { UI.tab = 'chat'; UI.chat = id; render(); window.scrollTo(0, document.body.scrollHeight); }
    else if (a === 'chatback') { UI.chat = null; render(); }
    else if (a === 'send') { const t = $('#msg').value.trim(); if (t) { await act('msg_send', { to: UI.chat, text: t }); window.scrollTo(0, document.body.scrollHeight); } }
    else if (a === 'chip') { await act('msg_send', { to: UI.chat, text: b.textContent }); window.scrollTo(0, document.body.scrollHeight); }
    else if (a === 'cancelopen') { UI.cancelOpen = id; render(); }
    else if (a === 'cancelback') { UI.cancelOpen = null; render(); }
    else if (a === 'cancel') { UI.cancelOpen = null; UI.calMenu = null; act('booking_cancel_date', { id, date: b.dataset.d }, 'Termin abgesagt'); }
    else if (a === 'end') { if (b.dataset.sure) act('booking_end', { id }, 'Erledigt'); else { b.dataset.sure = '1'; b.textContent = 'Wirklich? Nochmal tippen'; b.classList.remove('ghost'); } }
    else if (a === 'dday') { const d = UI.draft; d.days = d.days.indexOf(id) >= 0 ? d.days.filter(x => x !== id) : DAYS.filter(x => x === id || d.days.indexOf(x) >= 0); render(); }
    else if (a === 'offer') { const d = UI.draft; if (!d.hin && !d.rueck) { toast('Bitte Hin- oder Rückfahrt einschalten.'); return; } const days = d.days.filter(x => (UI.dayOk || DAYS).indexOf(x) >= 0); if (!days.length) { toast('Bitte mindestens einen Wochentag wählen.'); return; } if (d.route === 'fest' && !d.stops.length) { toast('Bitte mindestens einen Haltepunkt eintragen.'); return; } act('offer_create', Object.assign({}, d, { days, stops: d.route === 'fest' ? d.stops.map(withCoords) : [] }, withCoords(d.place)), 'Angebot veröffentlicht').then(ok => { if (ok) { UI.draft = null; render(); } }); }
    else if (a === 'offerend') { if (b.dataset.sure) act('offer_end', { id }, 'Angebot beendet'); else { b.dataset.sure = '1'; b.textContent = 'Wirklich beenden? Nochmal tippen'; } }
    else if (a === 'pay') act('bill_set', { key: id, status: 'gemeldet', via: b.dataset.via }, 'Als bezahlt gemeldet');
    else if (a === 'rcv') act('bill_set', { key: id, status: 'bestätigt' }, 'Erhalt bestätigt');
    else if (a === 'norcv') act('bill_set', { key: id, status: 'unklar' }, 'Gemeldet – bitte klärt es im Chat');
    else if (a === 'fb') act('feedback', { bookingId: b.dataset.b, date: b.dataset.d, kind: b.dataset.k }, 'Danke für dein Feedback');
    else if (a === 'fbprob') { UI.fbOpen = id; render(); }
    else if (a === 'fbback') { UI.fbOpen = null; render(); }
    else if (a === 'fbsend') { UI.fbOpen = null; act('feedback', { bookingId: b.dataset.b, date: b.dataset.d, kind: 'problem', text: ($('#fb-text') || {}).value || '' }, 'Vertraulich an die Schule gesendet'); }
    else if (a === 'install') { if (installEvt) { installEvt.prompt(); installEvt.userChoice.then(c => { if (c.outcome === 'accepted') LS.set('jdbk_inst', 'done'); installEvt = null; render(); }); } }
    else if (a === 'insthide') { LS.set('jdbk_inst', id); render(); }
    else if (a === 'logout') { if (b.dataset.sure) { LS.del('jdbk_token'); token = null; S = null; render(); } else { b.dataset.sure = '1'; b.textContent = 'Wirklich abmelden? Nochmal tippen'; } }
  });
  document.addEventListener('change', e => {
    const t = e.target, i = t.id;
    if (t.tagName === 'SELECT' && t.value === '__other') { const f = $('#' + i + '-finder'); if (f) { f.hidden = false; $('#' + i + '-q').focus(); } return; }
    if (i === 'q-from') { UI.q.from = t.value; render(); }
    else if (i === 'q-day') { UI.q.day = t.value; if (UI.q.rdays && UI.q.rdays.indexOf(t.value) < 0) UI.q.rdays = DAYS.filter(x => x === t.value || UI.q.rdays.indexOf(x) >= 0); render(); }
    else if (i === 'q-lesson') { UI.q.lesson = +t.value; render(); }
    else if (i === 'd-place') UI.draft.place = t.value;
    else if (i === 'd-arr') UI.draft.arrL = +t.value;
    else if (i === 'd-back') UI.draft.backL = +t.value;
    else if (i === 'd-auto') UI.draft.auto = t.checked;
    else if (i === 'd-stop' && t.value && PLACES[t.value]) { if (UI.draft.stops.indexOf(t.value) < 0) UI.draft.stops.push(t.value); render(); }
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
