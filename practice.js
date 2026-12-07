// practice.js – the three modes (wait / in tempo / listen), checking what you play, scoring,
// practising a passage in a loop, metronome and count-in, and a playback clock that runs on the audio clock
// (exact timing; the display follows what is audible right now).
import { $, S, store, emit, on, setMsg, setPlayLabel, noteName } from './core.js';
import { audio, tone, click, now, audibleTime, cancelScheduled } from './audio.js';
import { moveCursor, colorNote, flashCursor, uncolorAll, GREEN, BLACK } from './score.js';

export const reqNotes = s => s.notes.filter(n => S.hand === 'both' || n.h === S.hand);
const WIN = 0.28;           // in tempo mode a note may be this many seconds early or late
const LOOKAHEAD = 0.25;     // seconds of music handed to the audio clock in advance

// ---------- passage loop ----------
// S.loop = { on, from, to, a, b, end, passes, clean, errAtStart, up }  (a..b = step indexes, end = time the passage ends)
S.loop = { on: false, from: 1, to: 1, a: 0, b: 0, end: 0, passes: 0, clean: 0, errAtStart: 0, up: false };
const looping = () => S.loop.on && S.steps.length > 0;
const lastIdx = () => looping() ? S.loop.b : S.steps.length - 1;
const firstIdx = () => looping() ? S.loop.a : 0;
export const nextReq = from => { const last = lastIdx(); for (let k = from; k <= last; k++) if (reqNotes(S.steps[k]).length) return k; return last + 1; };
export const barRange = () => { const bs = S.steps.map(s => s.bar || 1); return bs.length ? [Math.min(...bs), Math.max(...bs)] : [1, 1]; };

/** Choose the passage: bars `from`–`to` (first time they are played). Returns false if there are no notes there. */
export function setLoop(on, from = S.loop.from, to = S.loop.to, quiet = false) {
  if (from > to) [from, to] = [to, from];
  const L = S.loop; L.from = from; L.to = to;
  let a = S.steps.findIndex(s => (s.bar || 1) >= from && (s.bar || 1) <= to);
  if (on && a < 0) { L.on = false; if (!quiet) setMsg('In Takt ' + from + '–' + to + ' gibt es keine Noten.', 'bad'); emit('loop-changed'); return false; }
  let b = a;   // the passage runs on until it leaves the bars or a repeat jumps back
  while (on && b + 1 < S.steps.length && (S.steps[b + 1].bar || 1) >= from && (S.steps[b + 1].bar || 1) <= to && !S.steps[b + 1].jump) b++;
  L.on = on; L.a = Math.max(0, a); L.b = Math.max(0, b);
  if (on) {
    const sb = S.steps[b], nxt = S.steps[b + 1];
    L.end = nxt && !nxt.jump ? nxt.t : sb.t + Math.max(0.3, ...sb.notes.map(n => n.d));
  }
  L.passes = 0; L.clean = 0;
  emit('loop-changed');
  restart();
  if (!quiet) setMsg(on ? '🔁 Takt ' + from + '–' + to + ' im Loop – üb, bis es sitzt.' : 'Wieder das ganze Stück.', 'ok');
  return true;
}
function resetPassage() {
  for (let k = S.loop.a; k <= S.loop.b; k++) { const s = S.steps[k]; for (const m of s.hit) colorNote(s, m, BLACK); s.hit = new Set(); s.done = false; }
}
/** One time through the passage is done: count it, maybe speed up, start again. */
function passDone() {
  const L = S.loop, errs = S.errors + S.misses - L.errAtStart;
  L.passes++; if (!errs) L.clean++;
  let note = 'Durchgang ' + L.passes + (errs ? ' – ' + errs + (errs === 1 ? ' Fehler' : ' Fehler') : ' fehlerfrei ✓') + ' · ' + L.clean + '× fehlerfrei';
  if (!errs && L.up && S.mode === 'tempo' && S.tempo < 1.5) { setTempo(Math.min(150, Math.round(S.tempo * 100) + 5)); note += ' · Tempo jetzt ' + Math.round(S.tempo * 100) + ' %'; emit('tempo-changed'); }
  L.errAtStart = S.errors + S.misses;
  resetPassage();
  setMsg('🔁 ' + note, errs ? '' : 'ok');
}

// ---------- metronome and count-in ----------
export const metroOn = () => store.get('metro', false);
export const countInOn = () => store.get('countIn', true);
/** Length of one bar (score seconds) around time t – used for the count-in. */
function barAt(t) {
  const bars = S.bars || [];
  let i = bars.length - 1; while (i > 0 && bars[i].t > t + 1e-6) i--;
  const b = bars[Math.max(0, i)];
  return b ? { beats: b.beats, len: (S.beats.find(x => x.t >= b.t - 1e-6) || { len: 60 / S.bpm }).len } : { beats: 4, len: 60 / S.bpm };
}

// ---------- playback clock ----------
// pos (score seconds at 100 %) = anchorPos + (audioTime - anchorAudio) * tempo
const clock = { anchorAudio: 0, anchorPos: 0, sched: 0, beat: 0, startT: 0, countIn: [] };
const audioAt = pos => clock.anchorAudio + (pos - clock.anchorPos) / S.tempo;
const audiblePos = () => clock.anchorPos + (audibleTime() - clock.anchorAudio) * S.tempo;
function anchor() {
  clock.anchorAudio = now() + 0.05; clock.anchorPos = S.pos;
  clock.sched = S.steps.findIndex(s => s.t >= S.pos - 1e-6); if (clock.sched < 0) clock.sched = S.steps.length;
  clock.sched = Math.max(clock.sched, firstIdx());   // in a loop the count-in bar stays silent
  clock.beat = (S.beats || []).findIndex(b => b.t >= S.pos - 1e-6); if (clock.beat < 0) clock.beat = (S.beats || []).length;
}
function schedule() {
  if (!S.playing || S.mode === 'wait') return;
  const horizon = clock.anchorPos + (now() + LOOKAHEAD - clock.anchorAudio) * S.tempo, last = lastIdx();
  while (clock.sched <= last && clock.sched < S.steps.length && S.steps[clock.sched].t <= horizon) {
    const s = S.steps[clock.sched++], when = audioAt(s.t);
    // listen: everything (or the chosen hand); in tempo: only the hand you are not playing
    const mine = n => S.mode === 'listen' ? (S.hand === 'both' || n.h === S.hand) : (S.hand !== 'both' && n.h !== S.hand);
    playStep(s, s.notes.filter(mine), (s.graces || []).filter(mine), S.mode === 'listen' ? 0.14 : 0.11, when);
  }
  while (clock.countIn.length && clock.countIn[0].t <= horizon) { const b = clock.countIn.shift(); click(audioAt(b.t), b.down); }
  const beats = S.beats || [], stop = looping() ? S.loop.end - 1e-3 : Infinity;
  while (clock.beat < beats.length && beats[clock.beat].t <= horizon) {
    const b = beats[clock.beat++];
    if (b.t < stop && (metroOn() || (countInOn() && b.t < clock.startT - 1e-6))) click(audioAt(b.t), b.down);
  }
}
setInterval(schedule, 30);

const GRACE = 0.065;   // seconds per grace note, played just before the beat
export const ARP_GAP = 0.06;   // seconds between the notes of a rolled chord (starts on the beat)
/** Play notes of one step with their articulation (staccato short, accents louder) and grace notes in front. */
function playStep(s, notes, graces, vol, when) {
  graces.forEach((g, i) => tone(g.m, GRACE * 1.3, vol * 0.8, when - (graces.length - i) * GRACE));
  const t0 = when || now();
  for (const n of notes) tone(n.m, (n.short ? Math.min(n.d, 0.5) * 0.45 : n.d) / S.tempo - (n.arp || 0) * ARP_GAP, vol * (n.accent ? 1.35 : 1), t0 + (n.arp || 0) * ARP_GAP);
}
const isGraceNear = (m, from, to) => { for (let k = Math.max(0, from); k <= to && k < S.steps.length; k++) if ((S.steps[k].graces || []).some(g => g.m === m)) return true; return false; };    // keeps the music going even when the screen stutters

/** Start position for tempo/listen: one bar before the first note (the count-in bar). */
function leadIn(startT) {
  const { beats, len } = barAt(startT), lead = beats * len;
  clock.startT = startT;
  // before the start of the piece there are no bars: make the count-in clicks up
  clock.countIn = [];
  if (countInOn() && startT - lead < (S.beats[0] ? S.beats[0].t : 0) - 1e-6)
    for (let k = beats; k >= 1; k--) { const t = startT - k * len; if (t < (S.beats[0] ? S.beats[0].t : 0) - 1e-6) clock.countIn.push({ t, down: k === beats }); }
  return startT - (countInOn() ? lead : Math.min(1.5, lead));
}

/** Called every frame by the main loop. */
export function update(dt) {
  if (!S.steps.length) return;
  if (S.mode === 'wait') {
    const target = S.steps[S.i] ? S.steps[S.i].t : S.steps[S.steps.length - 1].t + 1;
    if (accomp && S.hand !== 'both' && target > accomp.t0 && target - accomp.t0 < 8) {
      // one hand: move along with the other hand's music (in tempo), then wait at your next note
      const p = accomp.t0 + (performance.now() / 1000 - accomp.start) * S.tempo;
      S.pos = Math.max(S.pos, Math.min(target, p));
    } else S.pos += (target - S.pos) * Math.min(1, dt * 8);
    return;
  }
  if (!S.playing) return;
  schedule();
  S.pos = audiblePos();
  const before = S.i, last = lastIdx();
  while (S.i <= last && S.i < S.steps.length && S.steps[S.i].t <= S.pos) S.i++;
  if (S.i !== before && moveCursor(S.i - 1)) setMsg('↩ Wiederholung', 'ok');   // cursor = the note sounding now
  if (S.mode === 'tempo') {
    const win = WIN * S.tempo;
    for (let k = Math.max(firstIdx(), S.i - 8); k < S.i; k++) {
      const s = S.steps[k];
      if (s.done || S.pos - s.t <= win) continue;
      s.done = true;
      const missed = reqNotes(s).filter(n => !s.hit.has(n.m));
      if (missed.length) { S.misses += missed.length; setMsg('Verpasst: ' + missed.map(n => noteName(n.m)).join(', '), 'bad'); }
    }
  }
  if (looping()) {
    if (S.pos > S.loop.end + WIN * S.tempo) {            // passage over: back to its start (with a one-bar count-in)
      passDone(); cancelScheduled();
      S.pos = leadIn(S.steps[S.loop.a].t); S.i = S.loop.a; anchor(); moveCursor(S.loop.a);
    }
  } else if (S.i >= S.steps.length && S.pos > S.steps[S.steps.length - 1].t + 1.2) finish();
  hud();
}

// ---------- control ----------
export function restart() {
  cancelScheduled(); uncolorAll();
  S.steps.forEach(s => { s.hit = new Set(); s.done = false; });
  S.hits = S.errors = S.misses = 0; S.finished = false; S.pressed.clear(); S.flash.clear();
  S.loop.errAtStart = 0; accomp = null;
  const from = looping() ? S.loop.a : 0, first = nextReq(from);
  if (S.mode === 'wait') { S.i = first; S.pos = S.steps[first] ? S.steps[first].t : 0; }
  else { S.i = from; S.pos = leadIn(S.steps[first] ? S.steps[first].t : 0); }
  S.playing = false; setPlayLabel('Start');
  moveCursor(S.mode === 'wait' ? S.i : from); hud();
}
export function togglePlay() {
  audio();
  if (!S.steps.length) return;
  if (S.finished) restart();
  S.playing = !S.playing; setPlayLabel(S.playing ? 'Pause' : 'Start');
  if (S.mode === 'wait' && S.playing && S.hand !== 'both') {     // one hand: the other hand plays the bars before your first note
    const a = looping() ? S.loop.a : 0;
    if (S.i > a) { S.pos = S.steps[a].t; accompany(a, S.i); }
  }
  if (S.mode !== 'wait') { if (S.playing) anchor(); else { S.pos = audiblePos(); cancelScheduled(); } }
  if (S.playing) setMsg(S.mode === 'wait' ? 'Spiel die markierten Tasten – ich warte auf dich.' : S.mode === 'tempo' ? (countInOn() ? 'Ein Takt vorzählen – dann spiel mit.' : 'Los geht’s – spiel im Tempo mit.') : 'Hör zu …');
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
  const cur = S.steps[Math.min(S.mode === 'wait' ? S.i : Math.max(0, S.i - 1), S.steps.length - 1)];
  $('hBar').textContent = cur ? cur.bar || 1 : '–';
  $('fHit').textContent = '✓ ' + S.hits; $('fErr').textContent = '✗ ' + (S.errors + S.misses);
  $('fBar').textContent = 'T. ' + (cur ? cur.bar || 1 : '–');
  const a = looping() ? S.steps[S.loop.a].t : 0, z = looping() ? S.loop.end : (S.steps.length ? S.steps[S.steps.length - 1].t : 1);
  $('progBar').style.width = Math.max(0, Math.min(100, 100 * (S.pos - a) / ((z - a) || 1))) + '%';
}

// ---------- what you play ----------
function advanceWait() {
  const s = S.steps[S.i]; if (!s) return;
  if (!reqNotes(s).every(n => s.hit.has(n.m))) return;
  s.done = true;
  const from = S.i;
  S.i = nextReq(S.i + 1);
  if (S.hand !== 'both') accompany(from, S.i);       // the other hand plays on until your next note
  if (looping() && S.i > S.loop.b) {                 // end of the passage: count it and start it again
    passDone(); S.i = nextReq(S.loop.a); moveCursor(S.i); return;
  }
  const jumped = moveCursor(S.i);
  if (S.i >= S.steps.length) finish();
  else setMsg(jumped ? '↩ Wiederholung – weiter an der markierten Stelle' : 'Richtig! Weiter so.', 'ok');
}
/**
 * Practising one hand: play the other hand from step a up to (not including) step z, in tempo, starting now.
 * Whatever was still scheduled from the previous note is dropped, so it never runs ahead of you.
 */
function accompany(a, z) {
  cancelScheduled();
  const base = now() + 0.01, t0 = S.steps[a].t, other = n => n.h !== S.hand;
  accomp = { start: performance.now() / 1000, t0, until: S.steps[Math.min(z, S.steps.length - 1)] ? S.steps[Math.min(z, S.steps.length - 1)].t : t0 };
  for (let k = a; k < z && k < S.steps.length; k++) {
    const st = S.steps[k];
    playStep(st, st.notes.filter(other), k === a ? [] : (st.graces || []).filter(other), 0.12, base + (st.t - t0) / S.tempo);
  }
}
let accomp = null;   // { start, t0, until }: the falling notes follow the accompaniment while it plays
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
    } else if (isGraceNear(m, S.i, nextReq(S.i + 1))) {
      S.pressed.set(m, 'neutral');                 // a grace note: fine to play, never required
    } else if (S.steps[S.i - 1] && S.steps[S.i - 1].notes.some(n => n.m === m) && !s.hit.size) {
      S.pressed.set(m, 'neutral');                 // re-striking the note you just played is not a mistake
    } else wrong(m, 'Falsch: ' + noteName(m) + ' – gesucht: ' + req.filter(n => !s.hit.has(n.m)).map(n => noteName(n.m)).join(', '));
  } else {
    if (!S.playing || S.pos < clock.startT - WIN * S.tempo) return;    // count-in: nothing to judge yet
    const win = WIN * S.tempo; let found = null;
    for (let k = Math.max(firstIdx(), S.i - 3); k <= lastIdx() && S.steps[k].t <= S.pos + win; k++) {
      const s = S.steps[k];
      if (Math.abs(s.t - S.pos) <= win && reqNotes(s).some(n => n.m === m) && !s.hit.has(m)) { found = s; break; }
    }
    if (found) { found.hit.add(m); S.hits++; S.pressed.set(m, 'ok'); colorNote(found, m, GREEN); }
    else if (isGraceNear(m, S.i - 2, S.i + 2)) S.pressed.set(m, 'neutral');
    else wrong(m, 'Daneben: ' + noteName(m));
  }
  hud();
}
export function noteOff(m) { S.pressed.delete(m); }

export function initPractice() {
  S.mode = store.get('mode', 'wait'); S.hand = store.get('hand', 'both'); S.tempo = store.get('tempo', 70) / 100;
  S.loop.up = store.get('loopUp', false);
  on('loaded', () => {
    // a piece remembers its passage (set by the library before loading)
    const p = S.loopPref, [lo, hi] = barRange();
    S.loop.on = false; S.loop.from = p ? p.from : lo; S.loop.to = p ? p.to : Math.min(hi, lo + 3);
    if (p && p.on && setLoop(true, p.from, p.to, true)) return;
    restart();
  });
}
