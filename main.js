// main.js – starts the app: wires up all parts and runs the frame loop.
//
//   core.js       shared state (S), settings (store), helpers, event hub (on/emit)
//   audio.js      piano samples, synth, exact scheduling on the audio clock
//   score.js      reading MusicXML/MIDI into steps, sheet display, blue cursor, zoom
//   practice.js   wait / tempo / listen modes, checking notes, scoring, playback clock
//   draw.js       falling notes + keyboard canvases
//   fingering.js  finger numbers: file, own, automatic suggestion, quick entry
//   chords.js     chord names: printed ones, or worked out from the notes
//   library.js    pieces in IndexedDB, folders, adding files/ZIPs, backup
//   zip.js        file recognition and ZIP reader
//   input.js      MIDI piano, on-screen keys, computer keyboard
//   ui.js         top bar, panels, views, full screen, installation
//   demo.js       built-in example piece
import { S } from './core.js';
import { audio, preloadRange, tone, sampleCount, pendingCount } from './audio.js';
import { initScore, cursorNotes, osmd } from './score.js';
import { initPractice, update, noteOn } from './practice.js';
import { initDraw, draw } from './draw.js';
import { initFingering, getFingPos } from './fingering.js';
import { initChords, showChordHud } from './chords.js';
import { initLibrary, startLibrary } from './library.js';
import { initInput } from './input.js';
import { initUi } from './ui.js';
import { demoXml } from './demo.js';

initPractice();     // first: its 'loaded' handler resets the practice state before others draw
initScore();
initDraw();
initFingering();
initChords();
initLibrary();
initInput();
initUi();

// the first tap unlocks audio (browser rule) and fetches the piano samples for the open piece
addEventListener('pointerdown', function first() {
  removeEventListener('pointerdown', first, true); audio();
  const ms = S.steps.flatMap(s => s.notes.map(n => n.m)); if (ms.length) preloadRange(Math.min(...ms), Math.max(...ms));
}, true);

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  update(dt); draw(); showChordHud(S.pos);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
startLibrary();

// hooks for automated tests
Object.assign(window, { __S: S, __noteOn: noteOn, __demo: demoXml, __tone: tone, __buf: sampleCount, __pending: pendingCount, __fp: getFingPos, __cursorNotes: cursorNotes, __osmd: () => osmd });
