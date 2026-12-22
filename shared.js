// Gemeinsame Logik für App und Backend (wird in Code.gs mit eingefügt).
// Koordinaten sind ungefähre Ortsmitten. Entfernungen: Luftlinie x 1,3.
var SCHOOL = [50.9615, 6.933]; // Joseph-DuMont-Berufskolleg, Escher Str. 217
// ppk: Preis je gemeinsam gefahrenem km, ppd: Preis je Umweg-km, cap: alle Mitfahrenden zusammen höchstens so viel je gefahrenem km (PBefG),
// buf: Minuten Puffer vor Unterrichtsbeginn bzw. nach Unterrichtsende, stopKm: max. Entfernung zum Haltepunkt einer festen Route
var CFG = { ppk: 0.10, ppd: 0.40, cap: 0.20, speed: 28, buf: 10, stopKm: 3 };
// Stundenraster des JDBK – bitte mit dem echten Raster abgleichen: [Stunde, Beginn, Ende]
var LESSONS = [[1, '07:45', '08:30'], [2, '08:30', '09:15'], [3, '09:30', '10:15'], [4, '10:15', '11:00'], [5, '11:15', '12:00'],
  [6, '12:00', '12:45'], [7, '13:15', '14:00'], [8, '14:00', '14:45'], [9, '15:00', '15:45'], [10, '15:45', '16:30']];
function lessonOf(n) { for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i][0] === +n) return LESSONS[i]; return null; }
// Für ältere Angebote mit Uhrzeit: erste Stunde, die nach der Ankunft beginnt, bzw. letzte Stunde, die vor der Abfahrt endet.
function lessonFromArr(t) { if (!t) return 0; for (var i = 0; i < LESSONS.length; i++) if (mins(LESSONS[i][1]) >= mins(t)) return LESSONS[i][0]; return LESSONS[LESSONS.length - 1][0]; }
function lessonFromBack(t) { if (!t) return 0; var r = LESSONS[0][0]; for (var i = 0; i < LESSONS.length; i++) if (mins(LESSONS[i][2]) <= mins(t)) r = LESSONS[i][0]; return r; }
function arrL(o) { return +o.arrL || lessonFromArr(o.arr); }
function backL(o) { return +o.backL || lessonFromBack(o.back); }
function lessonText(dir, n) { var l = lessonOf(n); if (!l) return ''; return dir === 'hin' ? 'vor ' + n + '. Std. (' + l[1] + ')' : 'nach ' + n + '. Std. (' + l[2] + ')'; }
var DETOURS = [3, 5, 10, 15, 20]; // Auswahl für den maximalen Umweg der Fahrenden (Minuten)
var DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr'];
var DAYN = { Mo: 'Montag', Di: 'Dienstag', Mi: 'Mittwoch', Do: 'Donnerstag', Fr: 'Freitag' };
var PLACES = {
  'Köln-Bickendorf': [50.958, 6.900], 'Köln-Bilderstöckchen': [50.962, 6.925], 'Köln-Bocklemünd': [50.976, 6.870],
  'Köln-Braunsfeld': [50.940, 6.910], 'Köln-Buchheim': [50.958, 7.020], 'Köln-Chorweiler': [51.0225, 6.897],
  'Köln-Dellbrück': [50.975, 7.070], 'Köln-Deutz': [50.935, 6.975], 'Köln-Ehrenfeld': [50.948, 6.918],
  'Köln-Esch/Auweiler': [51.010, 6.860], 'Köln-Flittard': [51.010, 6.990], 'Köln-Höhenhaus': [50.985, 7.020],
  'Köln-Holweide': [50.970, 7.050], 'Köln-Innenstadt': [50.940, 6.955], 'Köln-Kalk': [50.940, 7.010],
  'Köln-Lindenthal': [50.930, 6.920], 'Köln-Longerich': [50.993, 6.910], 'Köln-Lövenich': [50.935, 6.835],
  'Köln-Merkenich': [51.050, 6.950], 'Köln-Mülheim': [50.962, 7.005], 'Köln-Neuehrenfeld': [50.955, 6.925],
  'Köln-Niehl': [50.985, 6.960], 'Köln-Nippes': [50.964, 6.953], 'Köln-Ossendorf': [50.975, 6.900],
  'Köln-Porz': [50.880, 7.060], 'Köln-Riehl': [50.960, 6.975], 'Köln-Rodenkirchen': [50.890, 6.990],
  'Köln-Sülz': [50.920, 6.920], 'Köln-Vogelsang': [50.965, 6.875], 'Köln-Weiden': [50.935, 6.830],
  'Köln-Weidenpesch': [50.980, 6.950], 'Köln-Worringen': [51.080, 6.860], 'Köln-Zollstock': [50.910, 6.945],
  'Bergheim': [50.955, 6.640], 'Bergisch Gladbach': [50.992, 7.135], 'Bonn': [50.737, 7.098], 'Brühl': [50.830, 6.905],
  'Dormagen': [51.093, 6.840], 'Düsseldorf': [51.227, 6.774], 'Elsdorf': [50.940, 6.570], 'Erftstadt': [50.810, 6.790],
  'Frechen': [50.912, 6.813], 'Grevenbroich': [51.090, 6.585], 'Hürth': [50.877, 6.876], 'Kerpen': [50.870, 6.700],
  'Langenfeld': [51.110, 6.950], 'Leichlingen': [51.106, 7.017], 'Leverkusen': [51.030, 6.984], 'Monheim': [51.090, 6.890],
  'Neuss': [51.200, 6.690], 'Overath': [50.930, 7.280], 'Pulheim': [50.999, 6.806], 'Rösrath': [50.895, 7.185],
  'Solingen': [51.170, 7.080], 'Troisdorf': [50.816, 7.155], 'Wesseling': [50.820, 6.975]
};
function kmBetween(a, b) { return Math.hypot((b[1] - a[1]) * 70, (b[0] - a[0]) * 111.2) * 1.3; }
function mins(t) { var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
function fmtT(m) { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// ---------- Strecken ----------
// ROUTES enthält echte Straßenstrecken (OSRM/OpenStreetMap): Schlüssel "A|B" (alphabetisch) -> [km, Minuten].
// Fehlt eine Strecke, wird geschätzt: Luftlinie x 1,3 bei 28 km/h.
var ROUTES = {};
var ROUTE_SERVER = 'https://router.project-osrm.org';
function ptOf(n) { return n === 'SCHOOL' ? SCHOOL : PLACES[n]; }
function rkey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
function legOf(a, b) {
  if (a === b) return { km: 0, min: 0, real: true };
  var r = ROUTES[rkey(a, b)];
  if (r) return { km: +r[0], min: +r[1], real: true };
  var km = kmBetween(ptOf(a), ptOf(b));
  return { km: km, min: km / CFG.speed * 60, real: false };
}
// Fehlende Strecken zwischen den genannten Orten als OSRM-Tabellenabfrage (eine Anfrage für alle Paare).
function routeTableUrl(names) {
  return ROUTE_SERVER + '/table/v1/driving/' + names.map(function (n) { var p = ptOf(n); return p[1] + ',' + p[0]; }).join(';') + '?annotations=distance,duration';
}
function missingPairs(names) {
  var out = [];
  for (var i = 0; i < names.length; i++) for (var j = i + 1; j < names.length; j++) if (names[i] !== names[j] && !ROUTES[rkey(names[i], names[j])]) out.push([names[i], names[j]]);
  return out;
}
function storeTable(names, t) {
  var added = {};
  if (!t || t.code !== 'Ok') return added;
  for (var i = 0; i < names.length; i++) for (var j = i + 1; j < names.length; j++) {
    var d1 = t.distances[i][j], d2 = t.distances[j][i], s1 = t.durations[i][j], s2 = t.durations[j][i];
    if (d1 == null || s1 == null) continue;
    var km = Math.round(((d1 + (d2 == null ? d1 : d2)) / 2) / 100) / 10, min = Math.round(((s1 + (s2 == null ? s1 : s2)) / 2) / 60);
    var k = rkey(names[i], names[j]);
    if (!ROUTES[k]) { ROUTES[k] = [km, min]; added[k] = ROUTES[k]; }
  }
  return added;
}
// Preis, Umweg und Abholzeit für eine Mitfahrt. taken = bereits bestätigte Mitfahrende (ohne die neue Person).
// Flexible Route: Abholung am Wohnort, Preis = Umweg-km × ppd + gemeinsame km × ppk.
// Feste Route: Einstieg am nächsten Haltepunkt (höchstens stopKm entfernt), kein Umweg, Preis = gemeinsame km × ppk.
function quote(offer, riderPlace, dir, taken) {
  if (!ptOf(offer.place) || !ptOf(riderPlace)) return null;
  var fixed = offer.route === 'fest', stops = offer.stops || [];
  var hS = legOf(offer.place, 'SCHOOL'), det = 0, detMin = 0, shared, drive, at = riderPlace, stopKm = 0, viaR, real, hr = null;
  if (fixed) {
    var best = null;
    stops.forEach(function (st) { if (!ptOf(st)) return; var k = kmBetween(ptOf(st), ptOf(riderPlace)) / 1.3; if (!best || k < best.k) best = { st: st, k: k }; });
    if (!best) return null;
    var sS = legOf(best.st, 'SCHOOL');
    at = best.st; stopKm = best.k; shared = sS.km; drive = Math.round(sS.min); viaR = hS.km; real = hS.real && sS.real;
  } else {
    hr = legOf(offer.place, riderPlace); var rS = legOf(riderPlace, 'SCHOOL');
    det = Math.max(0, hr.km + rS.km - hS.km); detMin = Math.max(0, Math.round(hr.min + rS.min - hS.min));
    shared = rS.km; drive = Math.round(rS.min); viaR = hr.km + rS.km; real = hS.real && hr.real && rS.real;
  }
  var lA = lessonOf(arrL(offer)), lB = lessonOf(backL(offer));
  var schoolArr = lA ? mins(lA[1]) - CFG.buf : 0, schoolDep = lB ? mins(lB[2]) + CFG.buf : 0;
  var pick = dir === 'hin' ? fmtT(schoolArr - drive) : fmtT(schoolDep + drive);
  // Abfahrt der fahrenden Person zu Hause (Hinweg) bzw. Ankunft zu Hause (Rückweg)
  var homeT = dir === 'hin' ? fmtT(schoolArr - Math.round(fixed ? hS.min : (hr.min + legOf(riderPlace, 'SCHOOL').min))) : fmtT(schoolDep + Math.round(fixed ? hS.min : (hr.min + legOf(riderPlace, 'SCHOOL').min)));
  var riders = (taken || 0) + 1, capPer = viaR * CFG.cap / riders;
  var pDet = Math.round(det * CFG.ppd * 100) / 100, pShared = Math.round(shared * CFG.ppk * 100) / 100, want = pDet + pShared;
  var free = offer.free === true || offer.free === 'ja';
  var capped = !free && want > capPer;
  var price = free ? 0 : Math.floor(Math.min(want, capPer) * 10) / 10;
  var maxDet = +offer.maxDet || 10;
  var fits = fixed ? stopKm <= CFG.stopKm : detMin <= maxDet;
  return { det: det, detMin: detMin, maxDet: maxDet, fits: fits, price: price, pick: pick, at: at, stopKm: stopKm, fixed: fixed, homeT: homeT,
    schoolT: dir === 'hin' ? fmtT(schoolArr) : fmtT(schoolDep), pDet: pDet, pShared: pShared, want: Math.round(want * 100) / 100, capPer: Math.round(capPer * 100) / 100,
    capped: capped, riders: riders, shared: shared, real: real };
}
// Passt ein Angebot zu einer Suche? Stunde gleich (genau) oder 1 Stunde Wartezeit (vorher da bzw. später zurück).
function lessonGap(offer, dir, lesson) {
  if (dir === 'hin') { if (!offer.arr && !offer.arrL) return -1; var g = +lesson - arrL(offer); return g >= 0 && g <= 1 ? g : -1; }
  if (!offer.back && !offer.backL) return -1; var g2 = backL(offer) - +lesson; return g2 >= 0 && g2 <= 1 ? g2 : -1;
}
// Alle Termine (JJJJ-MM-TT) eines Wochentags zwischen from und to, jeweils einschließlich.
function occurrences(dayName, from, to) {
  var wd = DAYS.indexOf(dayName) + 1, out = [];
  if (!wd || !from || !to || from > to) return out;
  var d = new Date(from + 'T12:00:00'), end = new Date(to + 'T12:00:00');
  while (d <= end) { if (d.getDay() === wd) out.push(ymd(d)); d.setDate(d.getDate() + 1); }
  return out;
}
