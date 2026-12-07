// score.js – the open piece: reading MusicXML (with OpenSheetMusicDisplay) or MIDI into practice steps,
// drawing the sheet, moving the blue cursor, colouring played notes and zooming.
import { $, S, store, setMsg, emit, isBlack } from './core.js';
import { preloadRange } from './audio.js';
import { demoXml } from './demo.js';

export let osmd = null;
const OSMD = () => window.opensheetmusicdisplay;
const isFocus = () => document.body.classList.contains('focus');
const zoomKey = () => isFocus() ? 'zoomF' : 'zoom';
const zoomDef = () => isFocus() ? (innerWidth < 700 ? 0.8 : 1.2) : (innerWidth < 700 ? 0.6 : 0.85);

function makeOsmd() {
  osmd = new (OSMD().OpenSheetMusicDisplay)($('sheet'), {
    autoResize: false, backend: 'svg', drawTitle: false, drawSubtitle: false, drawComposer: false, drawCredits: false,
    drawPartNames: false, drawFingerings: false, followCursor: false,
    cursorsOptions: [{ type: 0, color: '#3fb6ff', alpha: 0.55, follow: false }]
  });
  osmd.zoom = store.get(zoomKey(), zoomDef());
  try { osmd.EngravingRules.PageTopMargin = 2; osmd.EngravingRules.PageBottomMargin = 2; } catch (e) {}
}

/**
 * Walk the score exactly like the OSMD cursor does (only positions with visible voice entries),
 * so step k and the cursor always talk about the same moment.
 * Time follows the "enrolled" timestamp (keeps counting through repeats) and every tempo change.
 */
function buildStepsFromSheet() {
  const sheet = osmd.Sheet, it = sheet.MusicPartManager.getIterator();
  try { it.SkipInvisibleNotes = false; } catch (e) {}
  let bpm = sheet.DefaultStartTempoInBpm || 100; S.bpm = bpm;
  const steps = [], measures = [], bars = [], firstK = new Map();
  let lastM = -1, lastSrc = -1, lastTe = 0, t = 0, guard = 0;
  while (!it.EndReached && guard++ < 50000) {
    const en = it.CurrentEnrolledTimestamp, src = it.currentTimeStamp.RealValue;
    const te = en ? en.RealValue : src;
    t += (te - lastTe) * 240 / bpm; lastTe = te;          // 240 = seconds per whole note at 1 bpm (quarter beats)
    const b = it.CurrentBpm; if (b > 0 && b < 1000) bpm = b; // a tempo change counts from here on
    const k = steps.length, jump = src < lastSrc - 1e-9; lastSrc = src;
    const mi = it.CurrentMeasureIndex, sm = sheet.SourceMeasures[mi];
    if (mi !== lastM || jump) {
      lastM = mi; measures.push(t);
      const sig = sm && sm.ActiveTimeSignature, den = sig ? sig.Denominator : 4;
      bars.push({ t, mi, bar: sm ? sm.getPrintedMeasureNumber() : mi + 1, den, beats: sm && sm.Duration ? Math.max(1, Math.round(sm.Duration.RealValue * den)) : 4 });
    }
    const bar = bars.length ? bars[bars.length - 1].bar : 1;
    const notes = [];
    const ves = typeof it.CurrentVisibleVoiceEntries === 'function' ? it.CurrentVisibleVoiceEntries() : it.CurrentVoiceEntries;
    for (const ve of ves || []) {
      if (ve.IsGrace) continue;
      for (const n of ve.Notes) {
        if (n.isRest() || !n.Pitch) continue;
        if (n.NoteTie && n.NoteTie.StartNote !== n) continue;            // continuation of a tie: already sounding
        let len = n.Length.RealValue;
        if (n.NoteTie && n.NoteTie.Notes) len = n.NoteTie.Notes.reduce((a, x) => a + x.Length.RealValue, 0);
        const staff = n.ParentStaffEntry.ParentStaff.idInMusicSheet, m = n.halfTone + 12;
        const ff = n.Fingering && parseInt(n.Fingering.value, 10), fFile = ff >= 1 && ff <= 5 ? ff : 0;
        if (!firstK.has(n)) firstK.set(n, k);
        const ex = notes.find(x => x.m === m);
        if (ex) { ex.srcs.push(n); if (!ex.fFile) ex.fFile = fFile; }
        else notes.push({ m, d: Math.max(0.08, len * 240 / bpm), h: staff === 0 ? 'R' : 'L', srcs: [n], fFile, k0: firstK.get(n) });
      }
    }
    steps.push({ t, te, notes, hit: new Set(), done: false, jump, bar, mi });
    it.moveToNextVisibleVoiceEntry(false);
  }
  return { steps, measures, bars };
}

function buildStepsFromMidi(buf) {
  const midi = new window.Midi(buf);
  S.bpm = (midi.header.tempos[0] && midi.header.tempos[0].bpm) || 120;
  const tracks = midi.tracks.filter(t => t.notes.length);
  const avg = t => t.notes.reduce((a, n) => a + n.midi, 0) / t.notes.length;
  const top = [...tracks].sort((a, b) => avg(b) - avg(a))[0];
  const all = [];
  // two or more tracks: highest track = right hand; one track: split at middle C
  tracks.forEach(tr => tr.notes.forEach(n => all.push({ t: n.time, m: n.midi, d: Math.max(0.08, n.duration),
    h: tracks.length > 1 ? (tr === top ? 'R' : 'L') : (n.midi >= 60 ? 'R' : 'L') })));
  all.sort((a, b) => a.t - b.t);
  const steps = [];
  for (const n of all) {
    const last = steps[steps.length - 1];
    if (last && n.t - last.t < 0.04) { if (!last.notes.some(x => x.m === n.m)) last.notes.push(n); }
    else steps.push({ t: n.t, te: n.t, notes: [n], hit: new Set(), done: false });
  }
  const measures = [], bars = [], ts = midi.header.timeSignatures[0], num = (ts && ts.timeSignature[0]) || 4;
  const spm = 60 / S.bpm * num, end = all.length ? all[all.length - 1].t + 1 : 0;
  for (let t = 0, i = 0; t < end; t += spm, i++) { measures.push(t); bars.push({ t, mi: i, bar: i + 1, den: 4, beats: num }); }
  steps.forEach(s => { s.bar = Math.floor(s.t / spm + 1e-6) + 1; s.mi = s.bar - 1; });
  return { steps, measures, bars, name: midi.name };
}

async function loadXml(content, name) {
  $('sheetMsg').style.display = 'none'; $('sheet').style.display = '';
  setMsg('Lade Noten …');
  if (!osmd) makeOsmd();
  await osmd.load(content);
  osmd.render();
  osmd.cursor.SkipInvisibleNotes = false;
  osmd.cursor.reset(); osmd.cursor.show(); S.cursorStep = 0;
  const r = buildStepsFromSheet();
  S.kind = 'xml';
  setup(r, (osmd.Sheet.TitleString || '').trim() || name);
}
function loadMidi(buf, name) {
  const r = buildStepsFromMidi(buf);
  S.kind = 'midi';
  $('sheet').style.display = 'none';
  const m = $('sheetMsg'); m.style.display = 'grid';
  m.textContent = 'MIDI-Dateien enthalten kein Notenbild – hier gibt es nur fallende Noten. Für das Notenblatt eine MusicXML-Datei (.musicxml, .mxl) öffnen.';
  setup(r, r.name || name);
}
function setup({ steps, measures, bars }, title) {
  S.steps = steps; S.measures = measures; S.bars = bars; S.beats = makeBeats(steps, bars);
  $('title').textContent = title || 'Ohne Titel';
  const ms = steps.flatMap(s => s.notes.map(n => n.m));
  if (ms.length) {   // keyboard range: the piece plus a little air, starting on C or F, ending on E or H
    let lo = Math.min(...ms, 60) - 2, hi = Math.max(...ms, 72) + 2;
    while (isBlack(lo) || (lo % 12 !== 0 && lo % 12 !== 5)) lo--;
    while (isBlack(hi) || (hi % 12 !== 4 && hi % 12 !== 11)) hi++;
    S.lo = Math.max(21, lo); S.hi = Math.min(108, hi);
    preloadRange(Math.min(...ms), Math.max(...ms));
  }
  emit('loaded');
  setMsg(steps.length ? 'Bereit. Drück „Start“ oder spiel einfach los.' : 'In dieser Datei wurden keine Noten gefunden.');
}

/** Metronome beats: every bar split into its beats; times in score seconds. */
function makeBeats(steps, bars) {
  const beats = [], last = steps.length ? Math.max(...steps.slice(-8).map(s => s.t + Math.max(0, ...s.notes.map(n => n.d)))) : 0;
  bars.forEach((b, i) => {
    const end = i + 1 < bars.length ? bars[i + 1].t : Math.max(last, b.t + 0.1), len = (end - b.t) / b.beats;
    for (let k = 0; k < b.beats; k++) beats.push({ t: b.t + k * len, down: k === 0, len });
  });
  return beats;
}

/** Open a piece. kind: 'xml' | 'mxl' | 'midi' | 'demo'; data: Blob or text. */
export async function loadData(kind, data, name) {
  document.body.classList.toggle('nosheet', kind === 'midi');
  if (kind === 'midi') return loadMidi(data instanceof Blob ? await data.arrayBuffer() : data, name);
  if (kind === 'demo') return loadXml(demoXml(), name);
  return loadXml(kind === 'mxl' ? data : (data instanceof Blob ? await data.text() : data), name);
}

// ---------- cursor ----------
/**
 * Put the blue cursor on step k. Aligned by timestamp, not by counting moves,
 * so it can never drift ahead. Returns true if a repeat sign was crossed.
 */
export function moveCursor(k) {
  if (S.kind !== 'xml' || !osmd || !osmd.cursor || !osmd.cursor.Iterator || !S.steps.length) return false;
  const kk = Math.min(Math.max(0, k), S.steps.length - 1), c = osmd.cursor, from = S.cursorStep || 0;
  let jumped = false;
  if (kk > from) for (let j = from + 1; j <= kk; j++) if (S.steps[j].jump) { uncolorSteps(j); jumped = true; break; }
  const target = S.steps[kk].te, te = () => c.Iterator.CurrentEnrolledTimestamp.RealValue, eps = 1e-7;
  if (te() > target + eps) c.reset();
  let g = 0;
  while (!c.Iterator.EndReached && te() < target - eps && g++ < 100000) c.Iterator.moveToNextVisibleVoiceEntry(false);
  c.update();
  S.cursorStep = kk;
  const el = c.cursorElement, wrap = $('sheetWrap');
  if (el && wrap.clientHeight > 40) {
    const top = el.offsetTop, h = el.offsetHeight;
    if (top < wrap.scrollTop + 10 || top + h > wrap.scrollTop + wrap.clientHeight - 10)
      wrap.scrollTo({ top: Math.max(0, top - wrap.clientHeight * 0.15), behavior: 'smooth' });
  }
  return jumped;
}
export function flashCursor() {
  try { const el = osmd && osmd.cursor && osmd.cursor.cursorElement; if (!el) return; el.classList.add('cbad'); setTimeout(() => el.classList.remove('cbad'), 500); } catch (e) {}
}

// ---------- colouring played notes ----------
const COLOR_OPTS = { applyToNoteheads: true, applyToStem: true, applyToFlag: true, applyToBeams: false, applyToLedgerLines: false };
export const GREEN = '#12a150', BLACK = '#000000';
export function colorNote(s, m, col) {
  if (S.kind !== 'xml' || !osmd) return;
  for (const n of s.notes) if (n.m === m && n.srcs) for (const src of n.srcs) {
    try { const g = osmd.EngravingRules.GNote(src); if (g) g.setColor(col, COLOR_OPTS); } catch (e) {}
  }
}
export function uncolorSteps(upto) { for (let j = 0; j < upto && j < S.steps.length; j++) for (const m of S.steps[j].hit) colorNote(S.steps[j], m, BLACK); }
export function uncolorAll() { uncolorSteps(S.steps.length); }
function recolorAll() {   // after a re-render: only the current pass of a repeat stays green
  let from = 0; for (let j = 0; j <= (S.cursorStep || 0) && j < S.steps.length; j++) if (S.steps[j].jump) from = j;
  for (let j = from; j < S.steps.length; j++) for (const m of S.steps[j].hit) colorNote(S.steps[j], m, GREEN);
}

// ---------- render / zoom ----------
export function rerender() {
  if (!osmd || S.kind !== 'xml' || !osmd.Sheet) return;
  const k = S.cursorStep || 0;
  osmd.render(); osmd.cursor.reset(); osmd.cursor.show(); S.cursorStep = 0;
  moveCursor(k); recolorAll(); emit('rendered');
}
export function zoomBy(f) {
  if (!osmd || S.kind !== 'xml') return;
  osmd.zoom = Math.max(0.35, Math.min(2.5, osmd.zoom * f)); store.set(zoomKey(), osmd.zoom); rerender();
}
export function applyZoom() { if (osmd && S.kind === 'xml' && osmd.Sheet) { osmd.zoom = store.get(zoomKey(), zoomDef()); rerender(); } }

export function initScore() {
  $('zIn').onclick = () => zoomBy(1.15); $('zOut').onclick = () => zoomBy(1 / 1.15);
  let t = 0, lastW = 0;   // the sheet re-flows when its width changes (rotation, split screen)
  new ResizeObserver(() => { const w = $('sheetWrap').clientWidth; if (w === lastW) return; lastW = w; clearTimeout(t); t = setTimeout(rerender, 350); }).observe($('sheetWrap'));
}

/** For tests: the notes under the cursor as "E4+C3". */
export function cursorNotes() {
  try { return osmd.cursor.NotesUnderCursor().filter(n => n.Pitch && !n.isRest()).map(n => { const m = n.halfTone + 12; return ['C','Cis','D','Dis','E','F','Fis','G','Gis','A','B','H'][m % 12] + (Math.floor(m / 12) - 1); }).join('+'); } catch (e) { return '?'; }
}

/** Boxes of the printed measures (index mi) in sheet-scroll coordinates: [{ mi, bar, x, y, w, h }]. */
export function measureBoxes() {
  const out = [];
  try {
    if (S.kind !== 'xml' || !osmd || !osmd.GraphicSheet) return out;
    const svg = $('sheet').querySelector('svg'); if (!svg) return out;
    const wrap = $('sheetWrap'), wr = wrap.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    const ox = sr.left - wr.left + wrap.scrollLeft, oy = sr.top - wr.top + wrap.scrollTop, u = 10 * osmd.zoom;
    osmd.GraphicSheet.MeasureList.forEach((staves, mi) => {
      const ms = (staves || []).filter(Boolean); if (!ms.length) return;
      const a = ms[0].PositionAndShape, z = ms[ms.length - 1].PositionAndShape;
      out.push({ mi, bar: osmd.Sheet.SourceMeasures[mi].getPrintedMeasureNumber(),
        x: ox + a.AbsolutePosition.x * u, y: oy + (a.AbsolutePosition.y - 1.5) * u,
        w: a.Size.width * u, h: (z.AbsolutePosition.y + 4 + 1.5 - a.AbsolutePosition.y) * u });
    });
  } catch (e) { console.error(e); }
  return out;
}
