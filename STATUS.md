# STATUS — Übergabe an den nächsten Agenten

Stand: 2026-12-14, Version **0.32.0**, Branch `main` (Remote `origin` = github.com/marka87/openform-cad).
Diese Datei ist eine Momentaufnahme. **Maßgeblich für Plan, Pakete, Versionen und Log bleibt
[docs/TASKS.md](docs/TASKS.md)**, Regeln für Agenten stehen in [CLAUDE.md](CLAUDE.md) (gelten auch für Codex).

## 1. Zweck

OpenForm CAD: direkt-manipulatives 3D-CAD im Stil von Shapr3D auf OpenCascade, Open Source (MIT),
ohne Konto, Abo oder Cloud. Zielgruppe ist ein Nutzer, der heute mit Shapr3D/FreeCAD kleine
Fertigungsteile baut (Halter, Gehäuse, Adapter, Ersatzteile, 3D-Druck). Erfolgsmaß: diese Teile
lassen sich hier bauen und als STEP/STL/3MF fertigungstauglich exportieren.

Leitregel: **Zuverlässigkeit vor neuen Funktionen.** Neues wird nur gebaut, wenn es beim Bauen eines
echten Teils gestört hat (Feldnotizen in TASKS.md). Abstürze und Datenverlust gehen immer vor.
Nicht-Ziele: FEM, CAM, Baugruppen mit Gelenken, Rendering, Kollaboration, Cloud, KI in der App.

## 2. Stack und Abhängigkeiten

| Teil | Wofür |
|---|---|
| TypeScript (kein UI-Framework), Vite 8 | App, reines DOM |
| `replicad` + `replicad-opencascadejs` (**eigener Build unter `vendor/`**) | B-Rep-Kern (OpenCascade als WASM), läuft im Web Worker |
| `three` | 3D-Ansicht |
| `@salusoft89/planegcs` | Skizzen-Constraints (Löser) |
| Tauri 2 (`@tauri-apps/api`, `plugin-dialog`), Rust | Desktop-App Windows, Dateizugriff |
| vitest 5 | Kern-Tests (laufen gegen echtes OCCT-WASM in Node) |

Lizenzen: OCCT LGPL-2.1+Ausnahme, planegcs LGPL-2.0+, Rest MIT/Apache. Keine Abhängigkeit mit
Konto-, Lizenz- oder Cloud-Folge hinzufügen (harte Regel).

## 3. Starten, bauen, testen

Voraussetzung: Node.js 20+ (auf dem Rechner des Nutzers Node 24 aus WinGet, Pfad in `build.bat`).

```
npm install
npm run dev          # Browser: http://localhost:5173
npm test             # vitest run, alle Kern-Tests (müssen grün bleiben)
npm run build        # tsc + vite build nach dist/
```

Desktop (Windows, ohne Admin): Rust per rustup im Benutzerordner, LLVM-MinGW
(`winget install MartinStorsjo.LLVM-MinGW.UCRT`), einmalig `rustup set default-host x86_64-pc-windows-gnullvm`.

```
npm run desktop          # Tauri dev mit Live-Neuladen
npm run desktop:build    # Installer → src-tauri/target/release/bundle/nsis/
```

`build.bat` baut den Installer per Doppelklick. **Installer nur bauen, wenn der Nutzer es verlangt**;
sonst nur die Version hochzählen.

## 4. Ordnerstruktur

```
src/
  main.ts            UI, Werkzeuge, Interaktion, Seitenfeld, Datei öffnen/speichern (~3600 Zeilen, groß)
  model.ts           Datenmodell der Feature-Historie (.ofc), parseModel/Prüfung, Muster, Parameter
  kernel.ts          Geometrie mit replicad/OCCT: Features → Körper, Export, Zeichnung (sheetSVG)
  kernel.worker.ts   Web Worker: hält OCCT, nimmt Aufträge an (bauen, exportieren, messen), Neustart nach Absturz
  topo.ts            Stabile Flächen-/Kantenbezüge (Herkunft über OCCT-Historie), Fläche versetzen/löschen
  sketchSolver.ts    Anbindung planegcs
  trim.ts            Trimmen/Verlängern von Hilfslinien
  sheetEditor.ts     Maß-Editor der Zeichnung (Schnitt, Einzelheit, Bemaßung)
  refmesh.ts         STL/OBJ/3MF als Referenznetz
  desktop.ts         Tauri-Brücke (Dateien lesen/schreiben)
  *.test.ts          Kern-Tests (kernel.test, teile.test = Regressionsteile, refmesh, version)
src-tauri/           Rust-Hülle (main.rs: read_text, write_bytes atomar mit sync_all), tauri.conf.json, CSP
vendor/              eigener OpenCascade-WASM-Build (nötig für „Fläche löschen“), Schrift DejaVu Sans
example/             Beispieldateien (.ofc, .step, .stl)
docs/TASKS.md        Plan, Feldnotizen, Versionen, Log — einzige Arbeitsdatei
.github/workflows/opencascade.yml   baut den OCCT-WASM-Build von Hand (kein Test-CI)
```

## 5. Bisherige Schritte und Entscheidungen (mit Grund)

Funktionsumfang (fertig, nicht neu bauen): siehe Abschnitt „Fertig“ in CLAUDE.md und die Bedienungstabelle
in README.md. Kurz: Extrudieren/Bohren, Rundung/Fase, Schale, Drehkörper, Loft, Zug, Boolesche Ops,
mehrere Körper, Muster/Spiegeln, Gewinde, Rippe, Lippe/Falz, Entformungsschräge, Parameter, Skizzen mit
Constraints, Zeichnung (SVG/PDF/DXF) mit Schnitt und Einzelheit, Import STEP, Export STEP/STL/3MF/OBJ.

Wichtige Entscheidungen:
- **Flächenbezug über Herkunft** (OCCT Modified/Generated/IsDeleted), verankert an Feature-IDs; ein
  Fingerabdruck prüft nur. Nie still auf eine falsche Fläche rasten: rot = verloren, gelb = unsicher.
  Grund: Bezüge müssen Rebuild und Zurückspulen überstehen.
- **OCCT-Builder direkt über opencascade.js**, weil replicad die Historie wegwirft.
- **Eigener OCCT-Build in `vendor/`**, weil „Fläche löschen“ Klassen braucht, die der Standard-Build nicht hat.
  Pflicht bei jedem replicad-Update: Workflow `opencascade.yml` mit neuer REPLICAD_REF laufen lassen, dann voller Testlauf.
- **OCCT im Web Worker**, Worker antwortet immer (auch bei Fehlern) und startet nach WASM-Absturz selbst neu (0.29.1).
- **Jedes Ergebnis wird geprüft** (Gültigkeit, Volumen); gescheiterte Rundung rechnet den Stand davor neu,
  weil OCCT sonst den Ausgangskörper beschädigt. Export warnt bei ungültigen/roten Schritten.
- **Datensicherheit**: atomares Speichern (Nachbardatei + sync_all + umbenennen), Undo merkt sich den
  Dateipfad, Rückfrage bei ungespeicherten Änderungen, `.ofc` wird vor Übernahme geprüft (parseModel),
  Namen/Farben aus Dateien werden escaped, CSP `script-src 'self' 'wasm-unsafe-eval'`.
- **Desktop ohne Admin**: Rust-Toolchain gnullvm, Installer nur für den aktuellen Benutzer, unsigniert.
- **Layout**: feste Leisten (links Werkzeuge, rechts Baum + Eigenschaften), Mindestgröße 1024×576.
- **Shapr3D-Verhalten als Vorbild** bei Ziehen, Mustern, Kanten (Pfeil + Maßfeld), flacher Ansicht per Leertaste,
  Rechteck wächst von der Startecke.
- **Versionierung**: jedes Code-Paket hebt die Version (PATCH/MINOR) an 5 Stellen: package.json,
  package-lock.json (2×), src-tauri/Cargo.toml, src-tauri/Cargo.lock; Eintrag unter „Versionen“ in TASKS.md.
- **Arbeitsweise**: direkt auf `main` committen und pushen, keine Branches/PRs; ein Paket = ein Commit.

## 6. Was nicht funktioniert hat / verworfen wurde

- **KI-Assistent in der App** (Groq, später Google Agent Platform): gebaut, nach Audit in 0.30.0 komplett
  entfernt (Code, HTTP-Plugin, Netzwerk-Rechte). Gründe: Fehleranfälligkeit (429, Hänger, Schlüssel ging an
  falschen Anbieter), Sicherheitsfläche, Nutzer braucht es nicht. Nicht wieder einbauen.
- **Zweite orthografische Kamera** für die flache Ansicht: erst durch kleinen Öffnungswinkel (2°) ersetzt
  (0.28.4), dann doch echt orthografisch (0.29.0).
- **Rundung ins Schnittwerkzeug jeder Muster-Kopie legen** (Idee T15): gemessen, die Rundung war gar nicht
  teuer; Ursache war die Körperhülle je Kopie (`thruDepth`). Idee verworfen, Ursache behoben (0.30.2).
- **Minus vor dem Rechteckmaß** als Richtungsumweg (0.31.0) war nur ein Notbehelf; richtig gelöst durch
  Startecke + Zugrichtung `grow` (0.31.1). Minus funktioniert weiter.
- **Undo leeren beim Öffnen** (erste Fix-Idee für A3) verworfen: Undo ist die einzige Rettung nach
  versehentlichem Öffnen, stattdessen merkt sich jeder Undo-Eintrag den Dateipfad.
- **Teilen an einer Ebene für Halbkugeln**: für den Nutzer zu umständlich → Häkchen „Halbkugel“ (K2).
- **Obere Leiste mit „⋯ Mehr“** (L3): nicht gebaut, weil sie bei 1024 px ohnehin in eine Zeile passt.
- Bekannte Kern-Grenzen (zurückgestellt): Schale, die eine Fläche neben einer Rundung öffnet, bleibt rot;
  Rundung an Muster-Quelle nach dem Muster (Umweg: Rundung vors Muster).

## 7. Offene Probleme und nächste Schritte

Nach dem Arbeitsmodus in CLAUDE.md: TASKS.md lesen, DOING fortsetzen, sonst oberstes TODO.

Aktuell:
1. **T19 (Fehler, als Nächstes)**: Zeichnung eines Körpers, der nur aus einer Kugel besteht, bricht ab –
   `sheetSVG` (kernel.ts) wirft „Unexpected numItems value: 0“, vermutlich Projektion ohne Kanten.
   Nachstellen: Kreis r 7,25 als Kugel, Blatt A4. Fix + Kern-Test, PATCH-Version.
2. **Teil 4** (Gehäuse Stecker mit Dioden) ist DOING beim Nutzer; neue Feldnotizen kommen als T20 ff.
3. Nur der Nutzer kann: STEP in Fusion öffnen; Messen bestätigen; Layout in der Exe bei 1080p/125 %/4K prüfen.
4. Offen in TASKS: drei echte Teile als Regressionstest ins Repo (Zweck vom Nutzer erfragen);
   Feldnotizen auswerten (was dreimal stört, wird Paket).

„SPÄTER“-Liste (nur anfassen, wenn man ohnehin dort arbeitet): Speicherlecks bei Hilfskörpern (A7),
kaputte STEP wird bei jedem Rebuild neu gelesen (A9), Muster sucht Quelle in der ganzen Liste (A10),
Drucken/SVG-Wettlauf (A11), STEP ohne UTF-8 in der Desktop-App (A23), **kein Test-CI** (A24),
Undo lässt Mehrfachauswahl stehen (A25), Schließen-Rückfrage wirft → Fenster schließt nie (A29),
Maß-Editor flutet den Worker beim Ziehen (P4).

Stolpersteine für einen neuen Agenten:
- `src/main.ts` ist groß; nur dort aufräumen, wo ohnehin gearbeitet wird.
- Tests brauchen das WASM aus `vendor/`; erster Lauf dauert länger.
- Im Repo-Wurzelordner liegt eine **nicht versionierte Schlüsseldatei** (`geminikey_dontcommitpush.txt`,
  ignoriert) – nie committen. Ungetrackte STEP-Dateien in `docs/` gehören dem Nutzer, nicht anfassen.
- Ältere Dokumente (Vision, Roadmap, ausführliches Log) liegen in der Git-Historie, Commit `0f9525a`.
