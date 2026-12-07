// practice.js – the three modes (wait / in tempo / listen), checking what you play, scoring,
// and a playback clock that runs on the audio clock (exact timing, delayed visuals = audible sound).
import { $, S, store, emit, on, setMsg, setPlayLabel, noteName } from './core.js';
import { audio, tone, now, audibleTime, cancelScheduled } from './audio.js';
import { moveCursor, colorNote, flashCursor, uncolorAll, GREEN } from './score.js';

export const reqNotes = s => s.notes.filter(n => S.hand === 'both' || n.h === S.hand);
export const nextReq = from => { for (let k = from; k < S.steps.length; k++) if (reqNotes(S.steps[k]).length) return k; return S.steps.length; };
const WIN = 0.28;           // in tempo mode a note may be this many seconds early or late
const LOOKAHEAD = 0.25;     // seconds of music handed to the audio clock in advance
const LEAD_IN = 1.5;        // seconds before the first note when playing in tempo

// ---------- playback clock ----------
// pos (score seconds at 100 %) = anchorPos + (audioTime - anchorAudio) * tempo
const clock = { anchorAudio: 0, anchorPos: 0, sched: 0 };
const audioAt = pos => clock.anchorAudio + (pos - clock.anchorPos) / S.tempo;
const audiblePos = () => clock.anchorPos + (audibleTime() - clock.anchorAudio) * S.tempo;
function anchor() {
  clock.anchorAudio = now() + 0.05; clock.anchorPos = S.pos;
  clock.sched = S.steps.findIndex(s => s.t >= S.pos - 1e-6); if (clock.sched < 0) clock.sched = S.steps.length;
}
function schedule() {
  if (!S.playing || S.mode === 'wait') return;
  const horizon = clock.anchorPos + (now() + LOOKAHEAD - clock.anchorAudio) * S.tempo;
  while (clock.sched < S.steps.length && S.steps[clock.sched].t <= horizon) {
    const s = S.steps[clock.sched++], when = audioAt(s.t);
    // listen: everything (or the chosen hand); in tempo: only the hand you are not playing
    const play = S.mode === 'listen' ? reqNotes(s) : S.hand === 'both' ? [] : s.notes.filter(n => n.h !== S.hand);
    for (const n of play) tone(n.m, n.d / S.tempo, S.mode === 'listen' ? 0.14 : 0.11, when);
  }
}
setInterval(schedule, 30);    // keeps the music going even when the screen stutters

/** Called every frame by the main loop. */
export function update(dt) {
  if (!S.steps.length) return;
  if (S.mode === 'wait') {
    const target = S.steps[S.i] ? S.steps[S.i].t : S.steps[S.steps.length - 1].t + 1;
    S.pos += (target - S.pos) * Math.min(1, dt * 8);
    return;
  }
  if (!S.playing) return;
  schedule();
  S.pos = audiblePos();
  const before = S.i;
  while (S.i < S.steps.length && S.steps[S.i].t <= S.pos) S.i++;
  if (S.i !== before && moveCursor(S.i - 1)) setMsg('↩ Wiederholung', 'ok');   // cursor = the note sounding now
  if (S.mode === 'tempo') {
    const win = WIN * S.tempo;
    for (let k = Math.max(0, S.i - 8); k < S.i; k++) {
      const s = S.steps[k];
      if (s.done || S.pos - s.t <= win) continue;
      s.done = true;
      const missed = reqNotes(s).filter(n => !s.hit.has(n.m));
      if (missed.length) { S.misses += missed.length; setMsg('Verpasst: ' + missed.map(n => noteName(n.m)).join(', '), 'bad'); }
    }
  }
  if (S.i >= S.steps.length && S.pos > S.steps[S.steps.length - 1].t + 1.2) finish();
  hud();
}

// ---------- control ----------
export function restart() {
  cancelScheduled(); uncolorAll();
  S.steps.forEach(s => { s.hit = new Set(); s.done = false; });
  S.hits = S.errors = S.misses = 0; S.finished = false; S.pressed.clear(); S.flash.clear();
  const first = nextReq(0);
  S.pos = (S.steps[first] ? S.steps[first].t : 0) - (S.mode === 'wait' ? 0 : LEAD_IN);
  S.i = S.mode === 'wait' ? first : 0;
  S.playing = false; setPlayLabel('Start');
  moveCursor(S.mode === 'wait' ? S.i : 0); hud();
}
export function togglePlay() {
  audio();
  if (!S.steps.length) return;
  if (S.finished) restart();
  S.playing = !S.playing; setPlayLabel(S.playing ? 'Pause' : 'Start');
  if (S.mode !== 'wait') { if (S.playing) anchor(); else { S.pos = audiblePos(); cancelScheduled(); } }
  if (S.playing) setMsg(S.mode === 'wait' ? 'Spiel die markierten Tasten – ich warte auf dich.' : S.mode === 'tempo' ? 'Los geht’s – spiel im Tempo mit.' : 'Hör zu …');
}
export function setTempo(pct) {
  const running = S.playing && S.mode !== 'wait';
  if (running) { S.pos = audiblePos(); cancelScheduled(); }
  S.tempo = pct / 100; store.set('tempo', pct);
  if (running) anchor();
}
export function setMode(v) { S.mode = v; store.set('mode', v); restart(); }
export function setHand(v) { S.hand = v; store.set('hand', v); restart(); }

function finish() {
  S.playing = false; S.finished = true; setPlayLabel('Start'); cancelScheduled();
  if (S.mode === 'listen') { setMsg('Ende des Stücks.'); return; }
  const tot = S.hits + S.errors + S.misses;
  $('dHit').textContent = S.hits; $('dErr').textContent = S.errors + S.misses; $('dAcc').textContent = accuracy();
  $('doneTxt').textContent = (S.mode === 'wait' ? 'Wartemodus' : 'Im Tempo') + ', ' + ({ both: 'beide Hände', R: 'rechte Hand', L: 'linke Hand' })[S.hand] +
    ', Tempo ' + Math.round(S.tempo * 100) + ' %.' + (S.misses ? ' Davon ' + S.misses + ' verpasste Noten.' : '');
  try { $('doneDlg').showModal(); } catch (e) {}
  emit('finished', tot ? Math.round(100 * S.hits / tot) : 0);
}
const accuracy = () => { const tot = S.hits + S.errors + S.misses; return tot ? Math.round(100 * S.hits / tot) + ' %' : '–'; };
export function hud() {
  $('hHit').textContent = S.hits; $('hErr').textContent = S.errors + S.misses; $('hAcc').textContent = accuracy();
  $('fHit').textContent = '✓ ' + S.hits; $('fErr').textContent = '✗ ' + (S.errors + S.misses);
  const tot = S.steps.length ? S.steps[S.steps.length - 1].t : 1;
  $('progBar').style.width = Math.max(0, Math.min(100, 100 * S.pos / (tot || 1))) + '%';
}

// ---------- what you play ----------
function advanceWait() {
  const s = S.steps[S.i]; if (!s) return;
  if (!reqNotes(s).every(n => s.hit.has(n.m))) return;
  s.done = true;
  if (S.hand !== 'both') s.notes.filter(n => n.h !== S.hand).forEach(n => tone(n.m, n.d / S.tempo, 0.12));   // the other hand sounds along
  S.i = nextReq(S.i + 1);
  const jumped = moveCursor(S.i);
  if (S.i >= S.steps.length) finish();
  else setMsg(jumped ? '↩ Wiederholung – weiter an der markierten Stelle' : 'Richtig! Weiter so.', 'ok');
}
function wrong(m, text) {
  S.errors++; S.pressed.set(m, 'bad'); S.flash.set(m, performance.now()); flashCursor(); setMsg(text, 'bad');
}
export function noteOn(m, src) {
  S.pressed.set(m, 'neutral');
  if (src !== 'midi') tone(m, 0.5);               // your own piano makes its own sound
  if (!S.steps.length || S.finished || S.mode === 'listen') return;
  if (S.mode === 'wait') {
    if (!S.playing) { S.playing = true; setPlayLabel('Pause'); }
    const s = S.steps[S.i]; if (!s) return;
    const req = reqNotes(s);
    if (req.some(n => n.m === m)) {
      if (!s.hit.has(m)) { s.hit.add(m); S.hits++; colorNote(s, m, GREEN); }
      S.pressed.set(m, 'ok'); advanceWait();
    } else if (S.steps[S.i - 1] && S.steps[S.i - 1].notes.some(n => n.m === m) && !s.hit.size) {
      S.pressed.set(m, 'neutral');                 // re-striking the note you just played is not a mistake
    } else wrong(m, 'Falsch: ' + noteName(m) + ' – gesucht: ' + req.filter(n => !s.hit.has(n.m)).map(n => noteName(n.m)).join(', '));
  } else {
    if (!S.playing) return;
    const win = WIN * S.tempo; let found = null;
    for (let k = Math.max(0, S.i - 3); k < S.steps.length && S.steps[k].t <= S.pos + win; k++) {
      const s = S.steps[k];
      if (Math.abs(s.t - S.pos) <= win && reqNotes(s).some(n => n.m === m) && !s.hit.has(m)) { found = s; break; }
    }
    if (found) { found.hit.add(m); S.hits++; S.pressed.set(m, 'ok'); colorNote(found, m, GREEN); }
    else wrong(m, 'Daneben: ' + noteName(m));
  }
  hud();
}
export function noteOff(m) { S.pressed.delete(m); }

export function initPractice() {
  S.mode = store.get('mode', 'wait'); S.hand = store.get('hand', 'both'); S.tempo = store.get('tempo', 70) / 100;
  on('loaded', restart);
}
