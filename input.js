// input.js – where notes come from: your MIDI piano, the on-screen keys, or the computer keyboard.
import { $, store } from './core.js';
import { noteOn, noteOff, togglePlay } from './practice.js';
import { keyAt } from './draw.js';
import { updateSoundInfo } from './audio.js';

let midiAccess = null;
function setMidi(on, txt) { $('midiPill').classList.toggle('on', on); $('midiTxt').textContent = txt; $('midiPill').title = txt; }
// A key cannot be struck twice without being released. Some pianos appear as two MIDI inputs (USB + Bluetooth,
// or two ports) and send every note twice; without this, a repeated note in the score would be skipped.
const down = new Set();
function onMidi(ev) {
  const [st, d1, d2] = ev.data, cmd = st & 0xf0;
  if (cmd === 0x90 && d2 > 0) { if (down.has(d1)) return; down.add(d1); noteOn(d1, 'midi'); }
  else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) { if (!down.has(d1)) return; down.delete(d1); noteOff(d1); }
}
function bindInputs() {
  const ins = [...midiAccess.inputs.values()], sel = $('midiSel'), chosen = store.get('midiIn', '');
  sel.innerHTML = '';
  const all = document.createElement('option'); all.value = ''; all.textContent = 'Alle Eingänge'; sel.appendChild(all);
  ins.forEach(i => { const o = document.createElement('option'); o.value = i.id; o.textContent = i.name || 'MIDI-Gerät'; sel.appendChild(o); });
  sel.value = ins.some(i => i.id === chosen) ? chosen : '';
  ins.forEach(i => { i.onmidimessage = (!sel.value || sel.value === i.id) ? onMidi : null; });
  if (ins.length) setMidi(true, (sel.value ? ins.find(i => i.id === sel.value).name : ins[0].name) || 'Klavier verbunden');
  else setMidi(false, 'Kein Klavier gefunden');
  $('midiDetail').textContent = ins.length ? 'Gefunden: ' + ins.map(i => i.name).join(', ') : 'Noch kein MIDI-Gerät erkannt.';
}
async function initMidi() {
  if (!navigator.requestMIDIAccess) { setMidi(false, 'MIDI nicht verfügbar'); $('midiDetail').textContent = 'Dieser Browser oder diese Ansicht unterstützt kein Web-MIDI. Bitte die Seite direkt in Chrome öffnen.'; return; }
  try { midiAccess = await navigator.requestMIDIAccess(); midiAccess.onstatechange = bindInputs; bindInputs(); }
  catch (e) { setMidi(false, 'MIDI blockiert'); $('midiDetail').textContent = 'Der MIDI-Zugriff wurde abgelehnt oder ist hier gesperrt (' + (e && e.name || e) + '). In Chrome über das Schloss-Symbol in der Adresszeile erlauben.'; }
}

// computer keyboard: A W S E D F T G Z/Y H U J K O L = C4 … D5, space = start/pause
const KB = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, z: 8, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14 };
const typing = e => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || document.querySelector('dialog[open]') || document.body.classList.contains('editing');

export function initInput() {
  const keys = $('keys'), touches = new Map();
  keys.addEventListener('pointerdown', e => { e.preventDefault(); const m = keyAt(e); if (m == null) return; keys.setPointerCapture(e.pointerId); touches.set(e.pointerId, m); noteOn(m, 'touch'); });
  const up = e => { const m = touches.get(e.pointerId); if (m != null) { noteOff(m); touches.delete(e.pointerId); } };
  keys.addEventListener('pointerup', up); keys.addEventListener('pointercancel', up);
  addEventListener('keydown', e => {
    if (typing(e)) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    const k = KB[e.key.toLowerCase()]; if (k == null || e.repeat) return; noteOn(60 + k, 'kb');
  });
  addEventListener('keyup', e => { const k = KB[e.key.toLowerCase()]; if (k != null) noteOff(60 + k); });
  $('midiPill').onclick = () => { updateSoundInfo(); $('midiDlg').showModal(); };
  $('midiClose').onclick = () => $('midiDlg').close();
  $('midiRetry').onclick = initMidi;
  $('midiSel').onchange = e => { store.set('midiIn', e.target.value); bindInputs(); };
  initMidi();
}
