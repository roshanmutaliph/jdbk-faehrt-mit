# JDBK fährt mit – Testversion

Mitfahr-App für das Joseph-DuMont-Berufskolleg in Köln: Schüler*innen bieten Fahrgemeinschaften zur Schule an oder suchen welche. Die App berechnet Umweg, Abholzeit und Kostenanteil, plant wiederkehrende Fahrten, rechnet monatlich ab (Bezahlung untereinander, Status in der App), vergibt Abzeichen und hat einen Lehrkraft-Bereich (`#lehrkraft`).

**Testversion:** Bitte nur mit Testpersonen nutzen, bis Datenschutz, Schulleitung und Schulkonferenz zugestimmt haben.

## Aufbau
- `index.html`, `style.css`, `app.js`, `shared.js`, `config.js` – die Web-App (GitHub Pages)
- `backend/` – Google Apps Script. `Code.gs` entsteht mit `./build-backend.sh` aus `shared.js` und `backend/server.gs.js`.
- Daten: eine Google-Tabelle, die das Skript beim ersten Aufruf selbst anlegt („JDBK fährt mit – Testdaten“).

## Backend einrichten
1. `./build-backend.sh` ausführen, Inhalt von `backend/Code.gs` in ein neues Apps-Script-Projekt kopieren.
2. Oben `JOIN_CODE` und `ADMIN_CODE` setzen (nicht ins Repo committen).
3. Bereitstellen → Web-App → Ausführen als: ich, Zugriff: jeder.
4. Die Web-App-URL in `config.js` eintragen.

## Regeln im Code
- Preis: 0,10 € pro km Strecke der Mitfahrenden; alle Mitfahrenden zusammen höchstens 0,20 € pro gefahrenem km (gesetzliche Grenze für genehmigungsfreie Mitnahme).
- Umweg: legt jede fahrende Person selbst fest (3–20 Minuten). Zeitfenster 30 Minuten. Werte in `shared.js` (`CFG`, `DETOURS`).
- Orte sind ungefähre Ortsmitten (eigene Orte über OpenStreetMap-Suche, auf ~1 km gerundet).
- Strecken: echte Straßenrouten – mit Schlüssel `ORS_KEY` in den Skripteigenschaften über openrouteservice (HeiGIT, Heidelberg), sonst über OSRM (router.project-osrm.org, Demo-Server – für den Echtbetrieb eigenen Dienst oder openrouteservice nutzen); gespeichert in der Tabelle „Routes“. Fällt der Dienst aus: Luftlinie × 1,3.

## openrouteservice-Schlüssel hinterlegen
1. Kostenloses Konto auf openrouteservice.org (möglichst mit Schuladresse), Standard-Schlüssel erzeugen.
2. Apps-Script-Projekt → Projekteinstellungen (Zahnrad) → Skripteigenschaften → Eigenschaft `ORS_KEY` mit dem Schlüssel anlegen.
3. Keine neue Bereitstellung nötig; ab dem nächsten Aufruf werden neue Strecken über openrouteservice berechnet.
