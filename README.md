# MegaMidiMaster

Klavier üben im Browser: Noten (MusicXML) oder MIDI-Dateien laden, mit dem MIDI-Klavier spielen,
Wartemodus, Fehleranzeige, Fingersätze, Bibliothek mit Ordnern. Läuft als installierbare Web-App (PWA)
auf GitHub Pages, auch offline.

## Dateien

| Datei | Aufgabe |
|---|---|
| `index.html` | Aufbau der Seite (Leiste, Notenblatt, Tastatur, Dialoge) |
| `style.css` | Aussehen |
| `main.js` | Start: verbindet alle Teile, Bild-Schleife |
| `core.js` | gemeinsamer Zustand `S`, Einstellungen `store`, Hilfsfunktionen, Ereignisse `on`/`emit` |
| `audio.js` | Klavierklang (Samples + Ersatzton), exaktes Timing über die Audio-Uhr |
| `score.js` | MusicXML/MIDI einlesen → Schritte, Notenblatt (OpenSheetMusicDisplay), blauer Cursor, Zoom |
| `practice.js` | Modi Warten / Im Tempo / Anhören, Noten prüfen, Punkte, Abschnitt-Loop, Metronom/Einzählen, Abspiel-Uhr |
| `draw.js` | fallende Noten und Tastatur (Canvas) |
| `chords.js` | Akkordnamen: aus den Noten (gedruckt) oder aus den gespielten Tönen ermittelt |
| `fingering.js` | Fingersätze: aus Datei, eigene, Vorschläge, Eingabe per Antippen der Note |
| `fingeralgo.js` | Automatischer Fingersatz (Kostenmodell nach Parncutt/Jacobs/Balliauw, dynamische Programmierung; ohne DOM, auch in Node testbar) |
| `library.js` | Bibliothek in IndexedDB, Ordner, Dateien/ZIPs hinzufügen, Backup |
| `zip.js` | Dateityp am Inhalt erkennen, ZIP entpacken |
| `input.js` | MIDI-Klavier, Bildschirm-Tasten, PC-Tastatur |
| `ui.js` | Leiste, Menüs, Ansichten, Papierfarbe, Vollbild, App-Installation |
| `demo.js` | eingebautes Beispielstück |
| `sw.js` | Service Worker: offline, Empfang über Android „Teilen“ |
| `manifest.json`, `icon-*.png` | App-Name, Symbole, Teilen-Ziel |

## Wie die Teile zusammenspielen

* Ein Stück wird in **Schritte** zerlegt (`S.steps`): jeder Zeitpunkt, an dem Noten beginnen,
  mit Zeit `t` (Sekunden bei 100 % Tempo) und OSMD-Zeitstempel `te`.
  Der Cursor wird über `te` ausgerichtet, nicht durch Mitzählen – so kann er nicht davonlaufen.
* Beim Abspielen gibt `practice.js` die Noten mit 0,25 s Vorlauf an die Audio-Uhr (`audio.js`).
  Die Anzeige folgt der Zeit, die gerade *hörbar* ist (Android hat 50–300 ms Ausgabeverzögerung).
* **Wiedergabe-Details** (`score.js`): Vorschlagsnoten (`s.graces`) kurz vor dem Schlag, Staccato kürzer, Akzente lauter,
  Fermaten etwas gehalten, Arpeggien (Wellenlinie) gebrochen von unten (bzw. oben), rit./rall. bremsen über zwei Takte auf 65 %, accel. beschleunigt, Swing-Achtel (Off-Beat-Achtel auf das letzte Triolen-Drittel) bei „Swing“/„Shuffle“ in den Noten.
* **Loop:** `S.loop` hält die Takte von–bis und die Schritt-Indizes `a..b` des ersten Durchgangs. Am Ende des
  Abschnitts zählt `passDone()` den Durchgang und springt zurück (im Tempo mit einem Takt Einzählen).
  Der Abschnitt wird pro Stück in der Bibliothek gemerkt (`rec.loop`).
* Module rufen sich über Ereignisse auf: `loaded` (Stück geladen), `rendered` (Notenblatt neu gezeichnet),
  `fing-changed` (Fingersätze geändert → speichern), `loop-changed` (Abschnitt geändert → speichern, anzeigen),
  `tempo-changed`, `finished` (Durchgang fertig → Bestwert), `view`.

## Neue Version veröffentlichen

1. Geänderte Dateien ins Repository hochladen.
2. In `sw.js` die Zahl in `CACHE = 'mmm-v…'` erhöhen, wenn neue Dateien dazukommen.
3. In `core.js` `APP_VERSION` anpassen – steht unten in der Bibliothek.

Bibliotheken (über jsDelivr, feste Versionen): OpenSheetMusicDisplay 2.3.1, @tonejs/midi 2.0.28,
Klavier-Samples tonejs-instrument-piano-mp3 1.1.2 (MIT).

## Tests

`node tests/fingering-test.mjs` vergleicht den automatischen Fingersatz mit Lehrbuch-Fingersätzen (Tonleitern in allen Tonarten, Arpeggien, Hanon, Alberti-Bass, Akkorde). Bei Änderungen an `fingeralgo.js` vorher und nachher laufen lassen und `FING_ALGO` erhöhen, damit gespeicherte Vorschläge neu berechnet werden.
