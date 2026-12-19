#!/bin/sh
# Baut die Datei backend/Code.gs zum Einfügen in Google Apps Script (gemeinsame Logik + Server).
cat shared.js backend/server.gs.js > backend/Code.gs
