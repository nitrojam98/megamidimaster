// chords.js – chord names: printed in the score, or worked out from the notes when the score has none.
// S.chords = [{ t, name, k, bar, mi, gen }] (one entry at every bar start and at every chord change)
import { $, S, store, on, emit, esc } from './core.js';
import { osmd, measureBoxes, noteheadRect } from './score.js';
import { showFing as showFingNums } from './fingering.js';

export const chordsOn = () => store.get('chords', true);
const ROOT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const ROOT_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// [suffix, intervals from the root, extra cost for being a rarer/more complex chord]
const TYPES = [
  ['', [0, 4, 7], 0], ['m', [0, 3, 7], 0], ['7', [0, 4, 7, 10], 0.02], ['maj7', [0, 4, 7, 11], 0.04], ['m7', [0, 3, 7, 10], 0.03],
  ['m7b5', [0, 3, 6, 10], 0.06], ['dim', [0, 3, 6], 0.06], ['dim7', [0, 3, 6, 9], 0.07], ['+', [0, 4, 8], 0.08],
  ['sus4', [0, 5, 7], 0.06], ['sus2', [0, 2, 7], 0.12], ['6', [0, 4, 7, 9], 0.08], ['m6', [0, 3, 7, 9], 0.1],
  ['9', [0, 4, 7, 10, 2], 0.15], ['7sus4', [0, 5, 7, 10], 0.08], ['5', [0, 7], 0.12]
];

/** How well chord (root, type) explains the pitch-class weights w. */
function fit(root, type, w, bass, total) {
  const pcs = type[1].map(i => (root + i) % 12);
  let sc = 0;
  for (let pc = 0; pc < 12; pc++) sc += pcs.includes(pc) ? w[pc] : -0.8 * w[pc];
  // missing tones: root and 3rd matter, a missing 5th hardly – except in 6th chords (C6 without G is really Am)
  type[1].forEach((iv, j) => { if (w[pcs[j]] < 0.02 * total) sc -= (iv === 7 ? (type[0].includes('6') ? 0.15 : 0.05) : j === 0 ? 0.35 : 0.25) * total; });
  if (bass === root) sc += 0.12 * total;
  return sc - type[2] * total;
}
function bestChord(w, bass, total) {
  let best = null;
  for (let r = 0; r < 12; r++) for (const ty of TYPES) { const sc = fit(r, ty, w, bass, total); if (!best || sc > best.sc) best = { r, ty, sc }; }
  return best;
}

/** Pitch-class weights of everything sounding between t0 and t1 (left hand counts more: it usually carries the harmony). */
function weights(t0, t1, fromIdx) {
  const w = new Array(12).fill(0), steps = S.steps; let total = 0, low = 999;
  for (let k = fromIdx; k < steps.length && steps[k].t < t1; k++) for (const n of steps[k].notes) {
    const ov = Math.min(t1, steps[k].t + n.d) - Math.max(t0, steps[k].t); if (ov <= 0) continue;
    const wt = ov * (n.h === 'L' ? 1.6 : 0.8); w[n.m % 12] += wt; total += wt; if (n.m < low) low = n.m;
  }
  return { w, total, bass: low < 999 ? low % 12 : -1 };
}
/**
 * One chord per bar; a bar is split in half only when its two halves clearly differ.
 * The chord of the previous bar is kept when it still fits almost as well (no flickering between F7 and F9).
 */
function generate() {
  const out = [], bars = S.bars || [], steps = S.steps, names = (S.keyFifths || 0) <= 0 ? ROOT : ROOT_SHARP;
  const lastT = steps.length ? Math.max(...steps.slice(-8).map(s => s.t + Math.max(0, ...s.notes.map(n => n.d)))) : 0;
  let from = 0, cur = null;
  const nameOf = (c, bass) => names[c.r] + c.ty[0] + (bass >= 0 && bass !== c.r && c.ty[1].some(i => (c.r + i) % 12 === bass) ? '/' + names[bass] : '');
  const decide = (seg, sticky) => {
    const best = bestChord(seg.w, seg.bass, seg.total);
    if (sticky && cur && fit(cur.r, cur.ty, seg.w, seg.bass, seg.total) >= best.sc - 0.1 * seg.total) return cur;
    return best;
  };
  bars.forEach((b, i) => {
    const t0 = b.t, t1 = i + 1 < bars.length ? bars[i + 1].t : Math.max(lastT, b.t + 0.1);
    while (from < steps.length && steps[from].t + 8 < t0) from++;
    const whole = weights(t0, t1, from); if (whole.total <= 0) return;       // empty bar: the chord rings on
    const c = decide(whole, true);
    let parts = [[t0, c, whole]];
    if (b.beats >= 4 && b.beats % 2 === 0) {                                // two halves that clearly differ?
      const mid = t0 + (t1 - t0) / 2, A = weights(t0, mid, from), B = weights(mid, t1, from);
      for (let pc = 0; pc < 12; pc++) { B.w[pc] += 0.4 * A.w[pc]; } B.total += 0.4 * A.total;
      if (A.total > 0 && B.total > 0) {
        const ca = bestChord(A.w, A.bass, A.total), cb = bestChord(B.w, B.bass, B.total);
        const gain = ca.sc + cb.sc - fit(c.r, c.ty, A.w, A.bass, A.total) - fit(c.r, c.ty, B.w, B.bass, B.total);
        if ((ca.r !== cb.r || ca.ty !== cb.ty) && gain > 0.6 * whole.total) parts = [[t0, ca, A], [mid, cb, B]];
      }
    }
    for (const [t, ch, seg] of parts) { cur = ch; out.push({ t, name: nameOf(ch, seg.bass), gen: true }); }
  });
  return out;
}

function fromScore() {
  const out = [];
  S.steps.forEach((s, k) => { if (s.chord) out.push({ t: s.t, name: s.chord, k, gen: false }); });
  return out;
}

/** Build S.chords for the open piece. */
export function buildChords() {
  const printed = fromScore();
  S.chordsPrinted = printed.length > 0;
  S.chords = S.chordsPrinted ? printed : generate();
  // attach step index, bar and measure for display
  for (const c of S.chords) {
    if (c.k == null) { let k = S.steps.findIndex(s => s.t >= c.t - 1e-3); c.k = k < 0 ? S.steps.length - 1 : k; }
    const s = S.steps[c.k] || {}; c.bar = s.bar; c.mi = s.mi; c.exact = s.t != null && Math.abs(s.t - c.t) < 1e-3;
  }
}

/** The chord sounding at time t (score seconds). */
export function chordAt(t) {
  const cs = S.chords || []; let lo = 0, hi = cs.length - 1, r = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (cs[mid].t <= t + 1e-3) { r = cs[mid]; lo = mid + 1; } else hi = mid - 1; }
  return r;
}

/** Worked-out chords drawn above the staff (printed ones are drawn by the sheet itself). */
export function drawChordOverlay() {
  const L = $('chordLayer');
  if (!chordsOn() || S.chordsPrinted || S.kind !== 'xml' || !osmd || !osmd.Sheet || !S.chords) { L.innerHTML = ''; return; }
  const wrap = $('sheetWrap'), wr = wrap.getBoundingClientRect(), boxes = new Map(measureBoxes().map(b => [b.mi, b])), seen = new Set(), html = [];
  // highest note head in each bar, so the name sits above notes on ledger lines and their finger numbers
  // printed words (e.g. "Swing", tempo text) – chord names must not sit on top of them
  const words = [...$('sheet').querySelectorAll('svg text')].map(el => { const r = el.getBoundingClientRect(); return { l: r.left - wr.left + wrap.scrollLeft, r: r.right - wr.left + wrap.scrollLeft, t: r.top - wr.top + wrap.scrollTop, b: r.bottom - wr.top + wrap.scrollTop }; }).filter(r => r.r > r.l);
  const top = new Map();
  S.steps.forEach((st, k) => { for (const n of st.notes) { if (n.h !== 'R' || (n.k0 != null && n.k0 !== k)) continue; const r = n.srcs && noteheadRect(n.srcs[0]);
    if (r && r.height) { const y = r.top - wr.top + wrap.scrollTop; if (!top.has(st.mi) || y < top.get(st.mi)) top.set(st.mi, y); } } });
  for (const c of S.chords) {
    const box = boxes.get(c.mi); if (!box) continue;
    let x = null;
    const s = S.steps[c.k];
    if (c.exact && s) for (const n of s.notes) { if (n.k0 != null && n.k0 !== c.k) break; const r = n.srcs && noteheadRect(n.srcs[0]); if (r && r.width) { x = r.left - wr.left + wrap.scrollLeft; break; } }
    if (x == null) {   // chord change between notes: place it by time inside the bar
      const bars = S.bars || [], bi = bars.findIndex((b, i) => b.mi === c.mi && b.t <= c.t + 1e-6 && (!bars[i + 1] || bars[i + 1].t > c.t + 1e-6));
      const b0 = bars[bi], b1 = bars[bi + 1], len = b1 ? b1.t - b0.t : 1;
      x = box.x + box.w * (b0 ? Math.min(0.9, (c.t - b0.t) / len) : 0) + 8;
    }
    const key = c.mi + ':' + Math.round(x / 4); if (seen.has(key)) continue; seen.add(key);   // repeats: same place, draw once
    let y = Math.min(box.y - 4, (top.has(c.mi) ? top.get(c.mi) : box.y) - (showFingNums() ? 24 : 8));
    const wdt = 10 * c.name.length + 8;
    for (const r of words) if (x < r.r && x + wdt > r.l && y > r.t && y - 18 < r.b) y = r.t - 2;   // lift above printed text
    html.push(`<span style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px" title="aus den Noten ermittelt">${esc(c.name)}</span>`);
  }
  L.innerHTML = html.join('');
}

export function showChordHud(pos) {
  const on = chordsOn() && S.chords && S.chords.length;
  document.body.classList.toggle('chords', !!on);
  if (!on) return;
  const c = chordAt(pos), txt = c ? c.name : '–';
  if ($('hChord').textContent !== txt) { $('hChord').textContent = txt; $('fChord').textContent = txt; }
}

export function initChords() {
  on('loaded', () => {
    try { S.keyFifths = osmd && osmd.Sheet ? (osmd.Sheet.SourceMeasures[0].FirstInstructionsStaffEntries.find(Boolean).Instructions.find(i => i.Key !== undefined) || {}).Key || 0 : 0; } catch (e) { S.keyFifths = 0; }
    buildChords(); requestAnimationFrame(drawChordOverlay);
  });
  on('rendered', drawChordOverlay);
  on('chords-toggled', drawChordOverlay);
}
