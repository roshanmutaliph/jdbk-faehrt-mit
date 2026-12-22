// ===== JDBK fährt mit – Backend (Google Apps Script) =====
// Zugangscodes: vor dem Bereitstellen hier eintragen.
const JOIN_CODE = '__JOIN_CODE__';   // Code für die Registrierung der Testpersonen
const ADMIN_CODE = '__ADMIN_CODE__'; // Code für den Lehrkraft-Bereich
const TZ = 'Europe/Berlin';
const SHEETS = {
  Users: ['id', 'token', 'name', 'klasse', 'place', 'u18', 'status', 'created'],
  Offers: ['id', 'userId', 'place', 'days', 'arr', 'back', 'seats', 'free', 'active', 'created', 'maxDet', 'arrL', 'backL', 'route', 'stops', 'auto'],
  Bookings: ['id', 'offerId', 'riderId', 'driverId', 'day', 'dir', 'status', 'price', 'pick', 'start', 'end', 'created'],
  Cancels: ['bookingId', 'date', 'by', 'ts'],
  Messages: ['id', 'pair', 'from', 'text', 'ts'],
  Bills: ['key', 'status', 'via', 'updated'],
  Feedback: ['id', 'bookingId', 'date', 'from', 'about', 'kind', 'text', 'ts', 'status'],
  Places: ['name', 'lat', 'lon', 'created'],
  Routes: ['key', 'km', 'min', 'created'],
  Requests: ['id', 'userId', 'place', 'dir', 'lesson', 'days', 'active', 'created'],
  Notes: ['id', 'userId', 'text', 'tab', 'ts', 'read']
};

function doGet() { return json({ ok: true, app: 'JDBK fährt mit' }); }
function doPost(e) {
  let out;
  try { out = handle(JSON.parse(e.postData.contents)); }
  catch (err) { out = { ok: false, error: String(err && err.message || err) }; }
  return json(out);
}
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- Tabelle ----------
let _ss = null; const _hdr = {};
function ss() {
  if (_ss) return _ss;
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('SSID');
  if (id) _ss = SpreadsheetApp.openById(id);
  else { _ss = SpreadsheetApp.create('JDBK fährt mit – Testdaten'); p.setProperty('SSID', _ss.getId()); }
  return _ss;
}
function sh(name) {
  const s = ss();
  let t = s.getSheetByName(name);
  if (!t) {
    t = s.insertSheet(name);
    t.getRange('A:Z').setNumberFormat('@');
    t.appendRow(SHEETS[name]); t.setFrozenRows(1);
    const def = s.getSheetByName('Tabellenblatt1') || s.getSheetByName('Sheet1');
    if (def && s.getSheets().length > 1) s.deleteSheet(def);
  } else if (!_hdr[name]) {
    // neue Spalten in bestehenden Tabellen ergänzen
    const w = SHEETS[name].length, h = t.getRange(1, 1, 1, w).getValues()[0];
    if (h.join('|') !== SHEETS[name].join('|')) { t.getRange(1, 1, 1, w).setValues([SHEETS[name]]); t.getRange(1, 1, t.getMaxRows(), w).setNumberFormat('@'); }
  }
  _hdr[name] = 1;
  return t;
}
function rows(name) {
  const v = sh(name).getDataRange().getValues(), h = v.shift();
  return v.map((r, i) => { const o = { _row: i + 2 }; h.forEach((k, j) => o[k] = String(r[j])); return o; });
}
function add(name, obj) { sh(name).appendRow(SHEETS[name].map(k => obj[k] === undefined ? '' : String(obj[k]))); }
function upd(name, row, obj) {
  const t = sh(name), h = SHEETS[name];
  Object.keys(obj).forEach(k => { const c = h.indexOf(k); if (c >= 0) t.getRange(row, c + 1).setValue(String(obj[k])); });
}
function load() { const D = {}; Object.keys(SHEETS).forEach(k => D[k] = rows(k)); return D; }

// ---------- Hilfen ----------
function uid() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function today() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function now() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function clean(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n); }
function tm(s) { const m = String(s).match(/^(\d{1,2}):(\d{2})$/); if (!m) throw new Error('Bitte eine gültige Uhrzeit angeben.'); return fmtT(+m[1] * 60 + +m[2]); }
function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }
function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); }
function monthEnd(m) { const p = m.split('-').map(Number); return ymd(new Date(p[0], p[1], 0, 12)); }
function pairKey(a, b) { return [a, b].sort().join('|'); }
function sysMsg(a, b, text) { add('Messages', { id: uid(), pair: pairKey(a, b), from: 'system', text: text, ts: now() }); }
function note(userId, text, tab) { add('Notes', { id: uid(), userId: userId, text: clean(text, 300), tab: tab || '', ts: now(), read: '' }); }
const ddmm = s => { const d = String(s).split('-'); return d[2] + '.' + d[1] + '.'; };
// Angebotszeile aus der Tabelle in das Format, mit dem quote() rechnet
function offObj(o) { return { id: o.id, userId: o.userId, place: o.place, days: String(o.days).split(',').filter(Boolean), arr: o.arr, back: o.back, arrL: +o.arrL || 0, backL: +o.backL || 0, route: o.route === 'fest' ? 'fest' : 'flex', stops: String(o.stops || '').split('|').filter(Boolean), auto: o.auto === 'ja', seats: +o.seats, free: o.free === 'ja', maxDet: +o.maxDet || 10 }; }
function cancelSet(D) { const s = {}; D.Cancels.forEach(c => s[c.bookingId + '|' + c.date] = c.by); return s; }
function bookingDates(b, cs, t) {
  if (!b.start) return [];
  const to = b.end && b.end < t ? b.end : t;
  return occurrences(b.day, b.start, to).filter(d => !cs[b.id + '|' + d]);
}
function computeBills(D, t) {
  const cs = cancelSet(D), m = {};
  D.Bookings.forEach(b => {
    if (b.status !== 'bestätigt' && b.status !== 'beendet') return;
    const p = +b.price || 0; if (p <= 0) return;
    bookingDates(b, cs, t).forEach(d => {
      const k = b.riderId + '|' + b.driverId + '|' + d.slice(0, 7);
      const x = m[k] || (m[k] = { key: k, rider: b.riderId, driver: b.driverId, month: d.slice(0, 7), n: 0, amount: 0 });
      x.n++; x.amount = Math.round((x.amount + p) * 100) / 100;
    });
  });
  const st = {}; D.Bills.forEach(x => st[x.key] = x);
  return Object.keys(m).map(k => {
    const x = m[k], s = st[k];
    x.status = s ? s.status : 'offen'; x.via = s ? s.via : '';
    x.closed = x.month < t.slice(0, 7);
    x.daysOpen = x.closed ? daysBetween(monthEnd(x.month), t) : 0;
    return x;
  });
}
function badges(D, bills, t) {
  const cs = cancelSet(D), r = {};
  const B = id => r[id] || (r[id] = { rides: 0, cancels: 0, good: 0, punct: 0, late: false, bills: 0 });
  D.Bookings.forEach(b => { const n = bookingDates(b, cs, t).length; if (n) { B(b.riderId).rides += n; B(b.driverId).rides += n; } });
  D.Cancels.forEach(c => B(c.by).cancels++);
  D.Feedback.forEach(f => { if (f.kind === 'gut') B(f.about).good++; if (f.kind === 'puenktlich') { B(f.about).punct++; B(f.about).good++; } });
  bills.forEach(x => { if (!x.closed) return; if (x.status === 'bestätigt') B(x.rider).bills++; else if (x.daysOpen > 7) B(x.rider).late = true; });
  const out = {};
  Object.keys(r).forEach(id => {
    const x = r[id], l = [];
    if (x.bills > 0 && !x.late) l.push('Pünktlich bezahlt');
    if (x.rides >= 3 && x.cancels / (x.rides + x.cancels) < 0.05) l.push('Zuverlässig');
    if (x.punct >= 3) l.push('Pünktlich am Treffpunkt');
    if (x.good >= 3) l.push('Angenehme Fahrt');
    if (x.rides >= 20) l.push('Erfahren');
    out[id] = l;
  });
  return out;
}
function takenMap(D) {
  const m = {};
  D.Bookings.forEach(b => { if (b.status === 'bestätigt') { const k = b.offerId + '|' + b.day + '|' + b.dir; m[k] = (m[k] || 0) + 1; } });
  return m;
}
// Nach jeder neuen Zusage: alle Preise dieser Fahrt neu berechnen, damit die Summe unter der km-Grenze bleibt.
function repriceGroup(D, offer, day, dir) {
  const group = D.Bookings.filter(b => b.offerId === offer.id && b.day === day && b.dir === dir && b.status === 'bestätigt');
  const users = {}; D.Users.forEach(u => users[u.id] = u);
  ensureRoutes([offer.place, 'SCHOOL'].concat(group.map(b => users[b.riderId].place)));
  group.forEach(b => {
    const q = quote(offObj(offer), users[b.riderId].place, dir, group.length - 1);
    if (q && q.price < (+b.price || 0)) upd('Bookings', b._row, { price: q.price });
  });
}

// ---------- Eigene Orte ----------
// Zusätzliche Wohnorte, die Nutzer*innen über die Ortssuche eintragen (auf ca. 1 km gerundet).
function loadPlaces() {
  rows('Places').forEach(p => { if (!PLACES[p.name]) PLACES[p.name] = [+p.lat, +p.lon]; });
  rows('Routes').forEach(r => { ROUTES[r.key] = [+r.km, +r.min]; });
}
// Echte Straßenstrecken holen (OSRM) und in der Tabelle „Routes“ merken. Bei Fehlern bleibt die Schätzung.
// Mit Schlüssel in den Skripteigenschaften (ORS_KEY) wird openrouteservice (HeiGIT, Heidelberg) genutzt, sonst der OSRM-Demoserver.
function fetchTable(names) {
  const key = PropertiesService.getScriptProperties().getProperty('ORS_KEY');
  if (key) {
    const res = UrlFetchApp.fetch('https://api.openrouteservice.org/v2/matrix/driving-car', {
      method: 'post', contentType: 'application/json', headers: { Authorization: key }, muteHttpExceptions: true,
      payload: JSON.stringify({ locations: names.map(n => { const p = ptOf(n); return [p[1], p[0]]; }), metrics: ['distance', 'duration'] })
    });
    if (res.getResponseCode() !== 200) return null;
    const j = JSON.parse(res.getContentText());
    return { code: 'Ok', distances: j.distances, durations: j.durations };
  }
  const res = UrlFetchApp.fetch(routeTableUrl(names), { muteHttpExceptions: true });
  return res.getResponseCode() === 200 ? JSON.parse(res.getContentText()) : null;
}
function ensureRoutes(names) {
  names = names.filter((n, i) => ptOf(n) && names.indexOf(n) === i);
  if (!missingPairs(names).length) return;
  try {
    const t = fetchTable(names); if (!t) return;
    const added = storeTable(names, t);
    Object.keys(added).forEach(k => add('Routes', { key: k, km: added[k][0], min: added[k][1], created: now() }));
  } catch (e) { }
}
// Wohnorte werden auf ca. 1 km gerundet, Haltepunkte (öffentliche Orte, fine) auf ca. 100 m.
function ensurePlace(q, fine) {
  const name = clean(q.place, 48);
  if (!name) throw new Error('Bitte einen Ort angeben.');
  if (PLACES[name]) return name;
  const f = fine ? 1000 : 100, lat = Math.round(+q.lat * f) / f, lon = Math.round(+q.lon * f) / f;
  if (!isFinite(lat) || !isFinite(lon) || !lat || !lon) throw new Error('Bitte den Ort über die Ortssuche auswählen.');
  if (kmBetween(SCHOOL, [lat, lon]) > 110) throw new Error('Dieser Ort ist zu weit von der Schule entfernt.');
  add('Places', { name: name, lat: lat, lon: lon, created: now() });
  PLACES[name] = [lat, lon];
  return name;
}

// Neues Angebot: alle passenden Suchaufträge anderer benachrichtigen.
function notifyRequests(me, o) {
  const reqs = rows('Requests').filter(r => r.active === 'ja' && r.userId !== me.id && String(r.days).split(',').some(d => o.days.indexOf(d) >= 0) && lessonGap(o, r.dir, r.lesson) >= 0);
  if (!reqs.length) return;
  const names = [o.place, 'SCHOOL'].concat(o.stops, reqs.map(r => r.place));
  ensureRoutes(names.filter((n, i) => names.indexOf(n) === i).slice(0, 40));
  reqs.forEach(r => {
    const qt = quote(o, r.place, r.dir, 0); if (!qt || !qt.fits) return;
    const days = String(r.days).split(',').filter(d => o.days.indexOf(d) >= 0).join(', ');
    note(r.userId, `Neue passende Fahrt für deinen Suchauftrag: ${me.name} fährt ${days}, ${r.dir === 'hin' ? 'Hinweg ' + lessonText('hin', arrL(o)) : 'Rückweg ' + lessonText('rueck', backL(o))}${qt.fixed ? ', Haltepunkt ' + qt.at : ''}.`, 'suchen');
  });
}

// ---------- Anfragen ----------
function handle(q) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    loadPlaces();
    if (q.action === 'register') return register(q);
    if (q.action === 'admin') return admin(q);
    const me = rows('Users').find(u => u.token && u.token === String(q.token || ''));
    if (!me) throw new Error('Nicht angemeldet. Bitte neu registrieren.');
    if (me.status === 'gesperrt') throw new Error('Dein Zugang ist gesperrt. Bitte wende dich an die Ansprechperson der Schule.');
    const act = A[q.action]; if (!act) throw new Error('Unbekannte Aktion.');
    const res = act(me, q) || {};
    return Object.assign({ ok: true }, res);
  } finally { lock.releaseLock(); }
}
function register(q) {
  if (String(q.code || '').trim().toUpperCase() !== JOIN_CODE.toUpperCase()) throw new Error('Der Zugangscode stimmt nicht.');
  const name = clean(q.name, 40), kl = normKlasse(q.klasse);
  if (!name || !kl) throw new Error('Bitte Name, Klasse und Wohnort angeben.');
  const place = ensurePlace(q);
  const u = { id: uid(), token: Utilities.getUuid() + Utilities.getUuid(), name: name, klasse: kl, place: place, u18: q.u18 ? 'ja' : '', status: q.u18 ? 'wartet' : 'aktiv', created: now() };
  add('Users', u);
  return { ok: true, token: u.token };
}
// Klassen einheitlich speichern: Großbuchstaben, ohne Leerzeichen (bü 25 a → BÜ25A)
function normKlasse(s) { return clean(s, 20).toUpperCase().replace(/\s+/g, '').slice(0, 12); }
function needActive(me) { if (me.status !== 'aktiv') throw new Error('Unter 18: Die Schule muss zuerst das Einverständnis deiner Eltern freigeben.'); }
function partyOf(me, id) {
  const b = rows('Bookings').find(x => x.id === id);
  if (!b || (b.riderId !== me.id && b.driverId !== me.id)) throw new Error('Fahrt nicht gefunden.');
  return b;
}
const A = {
  state(me) {
    const D = load(), t = today(), bills = computeBills(D, t), bd = badges(D, bills, t);
    const users = {};
    D.Users.forEach(u => { if (u.status !== 'gesperrt') users[u.id] = { id: u.id, name: u.name, klasse: u.klasse, place: u.place, badges: bd[u.id] || [] }; });
    const offers = D.Offers.filter(o => o.active === 'ja' && users[o.userId]).map(offObj);
    const mine = D.Bookings.filter(b => b.riderId === me.id || b.driverId === me.id);
    const ids = {}; mine.forEach(b => { ids[b.id] = 1; ids['o:' + b.offerId + ':' + b.dir] = 1; });
    D.Offers.forEach(o => { if (o.userId === me.id) { ids['o:' + o.id + ':hin'] = 1; ids['o:' + o.id + ':rueck'] = 1; } });
    const cs = cancelSet(D);
    const given = {}; D.Feedback.forEach(f => { if (f.from === me.id) given[f.bookingId + '|' + f.date] = 1; });
    const fb = [];
    mine.forEach(b => {
      if (b.status !== 'bestätigt' && b.status !== 'beendet') return;
      const ds = bookingDates(b, cs, t), d = ds[ds.length - 1];
      if (d && daysBetween(d, t) <= 7 && !given[b.id + '|' + d]) fb.push({ bookingId: b.id, date: d, about: b.riderId === me.id ? b.driverId : b.riderId });
    });
    return {
      me: { id: me.id, name: me.name, klasse: me.klasse, place: me.place, u18: me.u18 === 'ja', status: me.status, badges: bd[me.id] || [] },
      users: users, offers: offers, taken: takenMap(D),
      bookings: mine.map(b => ({ id: b.id, offerId: b.offerId, riderId: b.riderId, driverId: b.driverId, day: b.day, dir: b.dir, status: b.status, price: +b.price || 0, pick: b.pick, start: b.start, end: b.end })),
      cancels: D.Cancels.filter(c => ids[c.bookingId]).map(c => ({ bookingId: c.bookingId, date: c.date, by: c.by })),
      msgs: D.Messages.filter(m => m.pair.split('|').indexOf(me.id) >= 0).slice(-400).map(m => ({ id: m.id, pair: m.pair, from: m.from, text: m.text, ts: m.ts })),
      bills: bills.filter(x => x.rider === me.id || x.driver === me.id),
      feedback: fb, today: t, cfg: CFG,
      requests: D.Requests.filter(r => r.userId === me.id && r.active === 'ja').map(r => ({ id: r.id, place: r.place, dir: r.dir, lesson: +r.lesson, days: r.days.split(',').filter(Boolean), created: r.created })),
      notes: D.Notes.filter(n => n.userId === me.id).slice(-40).reverse().map(n => ({ id: n.id, text: n.text, tab: n.tab, ts: n.ts, read: n.read === 'ja' })),
      routes: ROUTES,
      places: D.Places.reduce((m, p) => { m[p.name] = [+p.lat, +p.lon]; return m; }, {})
    };
  },
  // Strecken für die Suche: die App fragt über das Backend, damit der Routing-Dienst keine Schüler-IP sieht.
  routes(me, q) {
    const names = (q.names || []).filter((n, i, a) => ptOf(n) && a.indexOf(n) === i).slice(0, 40);
    ensureRoutes(names);
    const out = {};
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const k = rkey(names[i], names[j]); if (ROUTES[k]) out[k] = ROUTES[k]; }
    return { routes: out };
  },
  profile_place(me, q) {
    const place = ensurePlace(q);
    upd('Users', me._row, { place: place });
  },
  offer_create(me, q) {
    if (me.u18 === 'ja') throw new Error('Fahrten anbieten ist erst ab 18 möglich.');
    needActive(me);
    const days = (q.days || []).filter(d => DAYS.indexOf(d) >= 0);
    if (!days.length) throw new Error('Bitte mindestens einen Wochentag wählen.');
    const hin = q.hin !== false, rueck = q.rueck !== false;
    if (!hin && !rueck) throw new Error('Bitte Hin- oder Rückfahrt anbieten.');
    const lA = lessonOf(q.arrL), lB = lessonOf(q.backL);
    if ((hin && !lA) || (rueck && !lB)) throw new Error('Bitte die Unterrichtsstunde auswählen.');
    // Pro Person und Wochentag höchstens eine Hin- und eine Rückfahrt
    const busy = [];
    rows('Offers').forEach(o => { if (o.userId === me.id && o.active === 'ja' && ((hin && o.arr) || (rueck && o.back))) String(o.days).split(',').forEach(d => { if (days.indexOf(d) >= 0 && busy.indexOf(d) < 0) busy.push(d); }); });
    if (busy.length) throw new Error('Für ' + DAYS.filter(d => busy.indexOf(d) >= 0).join(', ') + ' bietest du diese Fahrt schon an. Pro Tag ist nur eine Hin- und eine Rückfahrt möglich – beende sonst erst das alte Angebot.');
    const place = ensurePlace(q);
    const fixed = q.route === 'fest';
    const stops = fixed ? (q.stops || []).slice(0, 6).map(st => ensurePlace(st, true)) : [];
    if (fixed && !stops.length) throw new Error('Bitte mindestens einen Haltepunkt eintragen.');
    const row = { id: uid(), userId: me.id, place: place, days: DAYS.filter(d => days.indexOf(d) >= 0).join(','), arr: hin ? lA[1] : '', back: rueck ? lB[2] : '', arrL: hin ? lA[0] : '', backL: rueck ? lB[0] : '', seats: String(Math.min(4, Math.max(1, +q.seats || 1))), free: q.free ? 'ja' : '', active: 'ja', created: now(), maxDet: String(DETOURS.indexOf(+q.maxDet) >= 0 ? +q.maxDet : 10), route: fixed ? 'fest' : 'flex', stops: stops.join('|'), auto: fixed && q.auto ? 'ja' : '' };
    add('Offers', row);
    notifyRequests(me, offObj(row));
  },
  offer_end(me, q) {
    const o = rows('Offers').find(x => x.id === q.id && x.userId === me.id);
    if (!o) throw new Error('Angebot nicht gefunden.');
    upd('Offers', o._row, { active: '' });
    const t = today();
    rows('Bookings').forEach(b => {
      if (b.offerId !== o.id) return;
      if (b.status === 'angefragt') upd('Bookings', b._row, { status: 'abgelehnt' });
      if (b.status === 'bestätigt') { upd('Bookings', b._row, { status: 'beendet', end: t }); sysMsg(b.riderId, b.driverId, 'Das Angebot wurde beendet. Die Fahrgemeinschaft endet heute.'); note(b.riderId, me.name + ' hat das Angebot beendet. Eure Fahrgemeinschaft (' + DAYN[b.day] + ') endet heute.', 'start'); }
    });
  },
  // Eigenes Angebot an einem Tag in einer Richtung absagen: gilt für alle Mitfahrenden dieses Tages.
  offer_cancel_date(me, q) {
    const o = rows('Offers').find(x => x.id === q.id && x.userId === me.id && x.active === 'ja');
    if (!o) throw new Error('Angebot nicht gefunden.');
    if (!isDate(q.date) || q.date < today()) throw new Error('Bitte ein Datum ab heute wählen.');
    if (q.dir !== 'hin' && q.dir !== 'rueck') throw new Error('Ungültige Richtung.');
    const day = DAYS[new Date(q.date + 'T12:00:00').getDay() - 1];
    if (String(o.days).split(',').indexOf(day) < 0) throw new Error('An diesem Tag fährst du laut Angebot nicht.');
    const cs = rows('Cancels'), key = 'o:' + o.id + ':' + q.dir;
    if (!cs.some(c => c.bookingId === key && c.date === q.date)) add('Cancels', { bookingId: key, date: q.date, by: me.id, ts: now() });
    rows('Bookings').forEach(b => {
      if (b.offerId !== o.id || b.day !== day || b.dir !== q.dir || b.status !== 'bestätigt') return;
      if (!cs.some(c => c.bookingId === b.id && c.date === q.date)) add('Cancels', { bookingId: b.id, date: q.date, by: me.id, ts: now() });
      sysMsg(b.riderId, b.driverId, `${me.name} fährt am ${ddmm(q.date)} nicht (${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}).`);
      note(b.riderId, `${me.name} hat die Fahrt am ${ddmm(q.date)} abgesagt (${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}).`, 'kalender');
    });
  },
  request_create(me, q) {
    const place = ensurePlace(q);
    const days = (q.days || []).filter(d => DAYS.indexOf(d) >= 0);
    if (!days.length) throw new Error('Bitte mindestens einen Wochentag wählen.');
    if ((q.dir !== 'hin' && q.dir !== 'rueck') || !lessonOf(q.lesson)) throw new Error('Bitte Richtung und Stunde wählen.');
    const mine = rows('Requests').filter(r => r.userId === me.id && r.active === 'ja');
    if (mine.length >= 10) throw new Error('Du hast schon 10 Suchaufträge. Lösche erst einen alten.');
    if (mine.some(r => r.place === place && r.dir === q.dir && +r.lesson === +q.lesson && r.days === days.join(','))) throw new Error('Diesen Suchauftrag hast du schon.');
    add('Requests', { id: uid(), userId: me.id, place: place, dir: q.dir, lesson: String(+q.lesson), days: DAYS.filter(d => days.indexOf(d) >= 0).join(','), active: 'ja', created: now() });
  },
  request_end(me, q) {
    const r = rows('Requests').find(x => x.id === q.id && x.userId === me.id);
    if (r) upd('Requests', r._row, { active: '' });
  },
  notes_read(me) {
    rows('Notes').forEach(n => { if (n.userId === me.id && n.read !== 'ja') upd('Notes', n._row, { read: 'ja' }); });
  },
  book(me, q) {
    needActive(me);
    const D = load();
    const o = D.Offers.find(x => x.id === q.offerId && x.active === 'ja');
    if (!o) throw new Error('Dieses Angebot gibt es nicht mehr.');
    if (o.userId === me.id) throw new Error('Das ist dein eigenes Angebot.');
    if (o.days.split(',').indexOf(q.day) < 0 || (q.dir !== 'hin' && q.dir !== 'rueck')) throw new Error('Ungültiger Tag.');
    if (!(q.dir === 'hin' ? o.arr : o.back)) throw new Error('Diese Person bietet diese Richtung nicht an.');
    if (D.Bookings.some(b => b.offerId === o.id && b.riderId === me.id && b.day === q.day && b.dir === q.dir && (b.status === 'angefragt' || b.status === 'bestätigt'))) throw new Error('Diese Fahrt hast du schon angefragt.');
    const taken = takenMap(D)[o.id + '|' + q.day + '|' + q.dir] || 0;
    if (taken >= +o.seats) throw new Error('Diese Fahrt ist leider schon voll.');
    ensureRoutes([o.place, me.place, 'SCHOOL']);
    const oo = offObj(o);
    if (oo.route === 'fest') ensureRoutes(oo.stops.concat([o.place, 'SCHOOL']));
    const qt = quote(oo, me.place, q.dir, taken);
    if (!qt || !qt.fits) throw new Error(oo.route === 'fest' ? `Kein Haltepunkt dieser Route liegt höchstens ${CFG.stopKm} km von deinem Wohnort entfernt.` : `Der Umweg (${qt ? qt.detMin : '?'} Min.) ist größer, als die fahrende Person anbietet (${oo.maxDet} Min.).`);
    const auto = oo.route === 'fest' && oo.auto;
    const row = { id: uid(), offerId: o.id, riderId: me.id, driverId: o.userId, day: q.day, dir: q.dir, status: auto ? 'bestätigt' : 'angefragt', price: qt.price, pick: qt.pick, start: auto ? today() : '', end: '', created: now() };
    add('Bookings', row);
    const where = qt.fixed ? 'Haltepunkt ' + qt.at : me.place;
    if (auto) {
      repriceGroup(load(), o, q.day, q.dir);
      sysMsg(me.id, o.userId, `Automatisch bestätigt: jeden ${DAYN[q.day]}, ${q.dir === 'hin' ? 'Einstieg' : 'Ausstieg'} ca. ${qt.pick} am ${where}.`);
      note(o.userId, `${me.name} fährt ab jetzt ${DAYN[q.day]}s mit (${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}, ${where}) – automatisch bestätigt.`, 'kalender');
      return { auto: true };
    }
    sysMsg(me.id, o.userId, `Neue Anfrage: ${DAYN[q.day]}, ${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}, ${q.dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${qt.pick} in ${where}.`);
    note(o.userId, `Neue Mitfahranfrage von ${me.name}: ${DAYN[q.day]}, ${q.dir === 'hin' ? 'Hinweg' : 'Rückweg'}.`, 'start');
  },
  booking_answer(me, q) {
    const D = load();
    const b = D.Bookings.find(x => x.id === q.id && x.driverId === me.id && x.status === 'angefragt');
    if (!b) throw new Error('Anfrage nicht gefunden.');
    if (!q.accept) { upd('Bookings', b._row, { status: 'abgelehnt' }); sysMsg(b.riderId, b.driverId, 'Die Anfrage wurde leider abgelehnt.'); note(b.riderId, `${me.name} hat deine Anfrage (${DAYN[b.day]}) leider abgelehnt.`, 'suchen'); return; }
    const o = D.Offers.find(x => x.id === b.offerId);
    const taken = takenMap(D)[o.id + '|' + b.day + '|' + b.dir] || 0;
    if (taken >= +o.seats) throw new Error('Alle Plätze sind schon vergeben.');
    const rider = D.Users.find(u => u.id === b.riderId);
    const oo = offObj(o);
    ensureRoutes([o.place, rider.place, 'SCHOOL'].concat(oo.stops));
    const qt = quote(oo, rider.place, b.dir, taken);
    upd('Bookings', b._row, { status: 'bestätigt', start: today(), price: qt.price, pick: qt.pick });
    b.status = 'bestätigt'; b.price = String(qt.price);
    repriceGroup(D, o, b.day, b.dir);
    sysMsg(b.riderId, b.driverId, `Bestätigt: jeden ${DAYN[b.day]}, ${b.dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${qt.pick}.`);
    note(b.riderId, `${me.name} hat deine Anfrage angenommen: jeden ${DAYN[b.day]}, ${b.dir === 'hin' ? 'Abholung' : 'Ankunft'} ca. ${qt.pick}.`, 'kalender');
  },
  booking_cancel_date(me, q) {
    const b = partyOf(me, q.id);
    if (!isDate(q.date) || q.date < today()) throw new Error('Bitte ein Datum ab heute wählen.');
    if (rows('Cancels').some(c => c.bookingId === b.id && c.date === q.date)) return;
    add('Cancels', { bookingId: b.id, date: q.date, by: me.id, ts: now() });
    const d = q.date.split('-');
    sysMsg(b.riderId, b.driverId, `${me.name} hat die Fahrt am ${d[2]}.${d[1]}. abgesagt.`);
    note(me.id === b.riderId ? b.driverId : b.riderId, `${me.name} hat die Fahrt am ${d[2]}.${d[1]}. abgesagt.`, 'kalender');
  },
  booking_end(me, q) {
    const b = partyOf(me, q.id);
    if (b.status === 'angefragt') upd('Bookings', b._row, { status: 'zurückgezogen' });
    else if (b.status === 'bestätigt') { upd('Bookings', b._row, { status: 'beendet', end: today() }); sysMsg(b.riderId, b.driverId, `${me.name} hat die Fahrgemeinschaft beendet.`); }
  },
  msg_send(me, q) {
    const to = rows('Users').find(u => u.id === q.to && u.status !== 'gesperrt');
    const text = clean(q.text, 500);
    if (!to || !text) throw new Error('Nachricht konnte nicht gesendet werden.');
    add('Messages', { id: uid(), pair: pairKey(me.id, to.id), from: me.id, text: text, ts: now() });
  },
  bill_set(me, q) {
    const p = String(q.key || '').split('|');
    if (p.length !== 3) throw new Error('Abrechnung nicht gefunden.');
    let status, via = '';
    if (me.id === p[0] && q.status === 'gemeldet') { status = 'gemeldet'; via = ['bar', 'PayPal', 'Überweisung'].indexOf(q.via) >= 0 ? q.via : 'bar'; }
    else if (me.id === p[1] && (q.status === 'bestätigt' || q.status === 'unklar')) status = q.status;
    else throw new Error('Das darfst du hier nicht ändern.');
    const ex = rows('Bills').find(x => x.key === q.key);
    if (ex) upd('Bills', ex._row, via ? { status: status, via: via, updated: now() } : { status: status, updated: now() });
    else add('Bills', { key: q.key, status: status, via: via, updated: now() });
    const other = me.id === p[0] ? p[1] : p[0];
    const MN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    const mm = p[2].split('-'); p[2] = MN[+mm[1] - 1] + ' ' + mm[0];
    const txt = { gemeldet: `${me.name} hat die Abrechnung ${p[2]} als bezahlt gemeldet (${via}).`, 'bestätigt': `${me.name} hat den Erhalt für ${p[2]} bestätigt.`, unklar: `${me.name} hat für ${p[2]} „nicht erhalten“ gemeldet. Bitte klärt das miteinander.` }[status];
    sysMsg(me.id, other, txt);
  },
  feedback(me, q) {
    const b = partyOf(me, q.bookingId);
    if (['gut', 'puenktlich', 'problem'].indexOf(q.kind) < 0 || !isDate(q.date)) throw new Error('Ungültiges Feedback.');
    if (rows('Feedback').some(f => f.bookingId === b.id && f.date === q.date && f.from === me.id)) return;
    add('Feedback', { id: uid(), bookingId: b.id, date: q.date, from: me.id, about: b.riderId === me.id ? b.driverId : b.riderId, kind: q.kind, text: clean(q.text, 300), ts: now(), status: q.kind === 'problem' ? 'neu' : '' });
  }
};

// ---------- Lehrkraft-Bereich ----------
function admin(q) {
  if (String(q.code || '') !== ADMIN_CODE) throw new Error('Der Code für den Lehrkraft-Bereich stimmt nicht.');
  if (q.op === 'user_status') {
    const u = rows('Users').find(x => x.id === q.id);
    if (!u || ['aktiv', 'gesperrt'].indexOf(q.status) < 0) throw new Error('Nicht gefunden.');
    upd('Users', u._row, { status: q.status }); return { ok: true };
  }
  if (q.op === 'report_status') {
    const f = rows('Feedback').find(x => x.id === q.id && x.kind === 'problem');
    if (!f || ['neu', 'gespraech', 'erledigt'].indexOf(q.status) < 0) throw new Error('Nicht gefunden.');
    upd('Feedback', f._row, { status: q.status }); return { ok: true };
  }
  const D = load(), t = today(), cs = cancelSet(D), bills = computeBills(D, t);
  const U = {}; D.Users.forEach(u => U[u.id] = u);
  const O = {}; D.Offers.forEach(o => O[o.id] = o);
  const week = ymd(new Date(new Date(t + 'T12:00:00').getTime() - 6 * 864e5));
  let rides7 = 0, km7 = 0; const months = {};
  D.Bookings.forEach(b => {
    const o = O[b.offerId], r = U[b.riderId]; if (!o || !r) return;
    const qt = quote(offObj(o), r.place, b.dir, 0); if (!qt) return;
    bookingDates(b, cs, t).forEach(d => {
      months[d.slice(0, 7)] = (months[d.slice(0, 7)] || 0) + qt.shared;
      if (d >= week) { rides7++; km7 += qt.shared; }
    });
  });
  const closed = bills.filter(x => x.closed), cnt = { offen: 0, gemeldet: 0, 'bestätigt': 0, unklar: 0 };
  closed.forEach(x => cnt[x.status] = (cnt[x.status] || 0) + 1);
  return {
    ok: true, today: t,
    users: D.Users.map(u => ({ id: u.id, name: u.name, klasse: u.klasse, place: u.place, u18: u.u18 === 'ja', status: u.status, created: u.created.slice(0, 10) })),
    reports: D.Feedback.filter(f => f.kind === 'problem').map(f => ({ id: f.id, date: f.date, about: U[f.about] ? U[f.about].name + ' (' + U[f.about].klasse + ')' : '?', text: f.text, status: f.status })).reverse(),
    stats: {
      users: D.Users.filter(u => u.status === 'aktiv').length, offers: D.Offers.filter(o => o.active === 'ja').length,
      groups: D.Bookings.filter(b => b.status === 'bestätigt').length, rides7: rides7, km7: Math.round(km7), co2_7: Math.round(km7 * 0.14),
      months: Object.keys(months).sort().map(m => ({ month: m, km: Math.round(months[m]), co2: Math.round(months[m] * 0.14) })),
      bills: cnt, billsTotal: closed.length, over30: closed.filter(x => x.status !== 'bestätigt' && x.daysOpen > 30).length
    }
  };
}
