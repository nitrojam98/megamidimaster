// fingeralgo.js – automatic piano fingering (pure functions, no DOM; also runs in Node for tests).
//
// Cost model after Parncutt et al. (1997) with the refinements of Jacobs (2001: key distances with
// "virtual" black keys between E–F and B–C) and Balliauw et al. (2017: span table for a medium hand,
// extra rules, chords). Our own additions: textbook chromatic fingering, block chords move as one
// hand, a melody voice inside chords, "one finger per white key" for chords, keys still held down.
// Weights were tuned against textbook fingerings (scales in all keys, arpeggios, Hanon, Alberti bass,
// chords) and fingerings printed in Mozart and Clara Schumann scores.
// The cheapest finger sequence per hand is found exactly with dynamic programming over pairs of
// consecutive events, so rules that look at three notes in a row are part of the optimum.

export const FING_ALGO = 2;   // raise when the suggestions change, so stored suggestions are redone

const BLACK = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];
const pc = m => ((m % 12) + 12) % 12;
const black = m => BLACK[pc(m)] === 1;
// Jacobs: 14 positions per octave (a virtual black key after E and after B)
const POS = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12];
const pos = m => 14 * Math.floor(m / 12) + POS[pc(m)];

// Right-hand spans in key units for a finger pair (low finger on the first note):
// [MinPrac, MinComf, MinRel, MaxRel, MaxComf, MaxPrac]  (Balliauw et al. 2017, medium hand)
const SPAN = {
  '1-2': [-8, -6, 1, 5, 8, 10], '1-3': [-7, -5, 3, 9, 12, 14], '1-4': [-5, -3, 5, 11, 13, 15], '1-5': [-2, 0, 7, 12, 14, 16],
  '2-3': [1, 1, 1, 2, 5, 7], '2-4': [1, 1, 3, 4, 6, 8], '2-5': [2, 2, 5, 6, 10, 12],
  '3-4': [1, 1, 1, 2, 2, 4], '3-5': [1, 1, 3, 4, 6, 8], '4-5': [1, 1, 1, 2, 4, 6],
};
const SAME = [0, 0, 0, 0, 0, 0];
function limits(f1, f2) {
  if (f1 === f2) return SAME;
  if (f1 < f2) return SPAN[f1 + '-' + f2];
  const s = SPAN[f2 + '-' + f1];
  return [-s[5], -s[4], -s[3], -s[2], -s[1], -s[0]];
}
const out = (d, lo, hi) => (d < lo ? lo - d : d > hi ? d - hi : 0);
// signed distance, positive in the direction thumb → little finger (up for the right hand, down for the left)
const dist = (a, b, hand) => (hand === 'L' ? pos(a) - pos(b) : pos(b) - pos(a));

export const W = {
  stretch: 1, rel: 1, prac: 10,           // beyond the comfortable / relaxed / practical span (per key unit)
  sameStep: 20, sameFinger: 12,           // same finger on the next key (step) / on another key nearby
  sameFingerChord: 1,                     // the same finger moving between chords (not the melody voice)
  chord: 2, idealChord: 1, blockShift: 0.4,
  ideal: 0.25,                            // "a step → neighbouring finger, a third → skip one"
  pos3: 2, posSize: 1, repeatDiff: 1, sameFar: 1,   // three notes: hand shift, repeated key, same finger around a turn
  thumbBlack: 3, thumbBlackNb: 3, fiveBlackNb: 2, thumbFive: 0.5,
  pass: 2, passBlack: 3, cross2: 3, cross4w: 2,     // thumb passing: same key colour, thumb on black, with 2, with 4 on white
  held: 8, slice: 1,
  gapRest: 0.2, gapShort: 0.5, longNote: 0.6,       // after a rest / short gap / long note the hand may move freely
};

const idealGap = (f1, a, f2, b) => {
  const u = Math.abs(pos(b) - pos(a)) - (f1 === 1 || f2 === 1 ? 1 : 0);
  return Math.abs(Math.abs(f2 - f1) - Math.min(4, Math.max(1, Math.round(u / 2))));
};

// note a with finger f1, then note b with finger f2
function pairCost(f1, a, f2, b, hand, inChords) {
  if (a === b) return f1 === f2 ? 0 : 0.5;
  const d = dist(a, b, hand);
  if (f1 === f2) return inChords ? W.sameFingerChord * (1 + Math.abs(d) / 4) : (Math.abs(a - b) <= 2 ? W.sameStep : W.sameFinger) + Math.abs(d);
  const [p0, c0, r0, r1, c1, p1] = limits(f1, f2);
  let c = W.stretch * out(d, c0, c1) + W.rel * out(d, r0, r1) + W.prac * out(d, p0, p1);
  if ((f1 === 1) !== (f2 === 1)) {                  // thumb passes under / a finger crosses over the thumb
    const tN = f1 === 1 ? a : b, oN = f1 === 1 ? b : a, of = f1 === 1 ? f2 : f1;
    if (hand === 'R' ? tN > oN : tN < oN) {
      c += (of === 2 ? W.cross2 : 0) + (of === 4 && !black(oN) ? W.cross4w : 0);
      if (black(tN) === black(oN)) c += W.pass;
      else if (black(tN)) c += W.passBlack;
    }
  }
  if (f2 === 1 && black(b) && !black(a)) c += W.thumbBlackNb;
  if (f1 === 1 && black(a) && !black(b)) c += W.thumbBlackNb;
  if (f2 === 5 && black(b) && !black(a)) c += W.fiveBlackNb;
  if (f1 === 5 && black(a) && !black(b)) c += W.fiveBlackNb;
  if ((f1 === 1 && f2 === 5) || (f1 === 5 && f2 === 1)) c += W.thumbFive;
  if ((d > 0) === (f2 > f1)) c += W.ideal * idealGap(f1, a, f2, b);
  return c;
}

// three single notes in a row
function tripleCost(f1, a, f2, b, f3, c, hand) {
  if (a === c) return f1 !== f3 ? W.repeatDiff : 0;
  const d = dist(a, c, hand), [, c0, , , c1] = limits(f1, f3), o = out(d, c0, c1);
  let k = o > 0 ? W.pos3 + W.posSize * o : 0;
  if ((b - a) * (c - b) > 0 && f1 === f3) k += W.sameFar;
  return k;
}

function combos(c, hand) {   // finger tuples for c notes given low → high
  const res = [];
  const rec = (start, acc) => {
    if (acc.length === c) { res.push(hand === 'R' ? acc.slice() : acc.slice().reverse()); return; }
    for (let f = start; f <= 5; f++) { acc.push(f); rec(f + 1, acc); acc.pop(); }
  };
  rec(1, []);
  return res;
}

function chordCost(fs, ns, hand) {
  let c = 0;
  for (let i = 0; i < fs.length; i++) {
    if (black(ns[i]) && fs[i] === 1) c += W.thumbBlack;
    for (let j = i + 1; j < fs.length; j++) {
      const [lo, hi] = fs[i] < fs[j] ? [i, j] : [j, i];
      const d = dist(ns[lo], ns[hi], hand), [p0, c0, r0, r1, c1, p1] = limits(fs[lo], fs[hi]);
      c += W.chord * (W.stretch * out(d, c0, c1) + W.rel * out(d, r0, r1)) + W.prac * out(d, p0, p1);
      if (j === i + 1) c += W.idealChord * idealGap(fs[i], ns[i], fs[j], ns[j]);
    }
  }
  return c;
}

// where the thumb would rest for this fingering, assuming a natural hand position
const handAt = (fs, ns, hand) => fs.reduce((s, f, i) => s + pos(ns[i]) + (hand === 'R' ? -2 : 2) * (f - 1), 0) / fs.length;
const gapWeight = (gap, dur) => (gap > 0.5 ? W.gapRest : gap > 0.15 ? W.gapShort : dur > 1.2 ? W.longNote : 1);

/**
 * Best fingering for one hand.
 * events: [{ t, end, hold, holdN: [end per note], ns: [midi ascending], fixed: [finger or 0 per note] }] in time order
 * returns: one finger tuple per event (same order as ns)
 */
export function fingerHand(events, hand) {
  const E = events.length;
  if (!E) return [];
  const opts = events.map(e => {
    let st = combos(e.ns.length, hand).filter(fs => fs.every((f, i) => !e.fixed[i] || e.fixed[i] === f));
    if (!st.length) st = [e.ns.map((m, i) => e.fixed[i] || 1)];
    return st.map(fs => ({ fs, c: chordCost(fs, e.ns, hand) }));
  });
  const trans = (j, A, B) => {
    const ea = events[j - 1], eb = events[j], na = ea.ns.length, nb = eb.ns.length;
    let tc = 0;
    if (na > 2 && nb > 2) tc = W.blockShift * Math.abs(handAt(A.fs, ea.ns, hand) - handAt(B.fs, eb.ns, hand));   // block chords move as one hand
    else {
      const ch = na > 1 || nb > 1, ta = hand === 'R' ? na - 1 : 0, tb = hand === 'R' ? nb - 1 : 0;              // ta/tb: melody voice
      for (let x = 0; x < na; x++) for (let y = 0; y < nb; y++) tc += pairCost(A.fs[x], ea.ns[x], B.fs[y], eb.ns[y], hand, ch && !(x === ta && y === tb));
      tc /= Math.max(na, nb);
    }
    if (na > 1 && na === nb && ea.ns.every((m, i) => m === eb.ns[i])) A.fs.forEach((f, i) => { if (f !== B.fs[i]) tc += W.slice; });
    let held = 0;     // a key of the previous event still held: that finger is busy
    if (ea.hold > eb.t + 0.01) ea.ns.forEach((m, x) => { if (ea.holdN[x] > eb.t + 0.01) B.fs.forEach((g, y) => { if (g === A.fs[x] && eb.ns[y] !== m) held += W.held; }); });
    return gapWeight(eb.t - ea.end, ea.end - ea.t) * tc + held + B.c;
  };
  if (E === 1) { let bi = 0; opts[0].forEach((o, i) => { if (o.c < opts[0][bi].c) bi = i; }); return [opts[0][bi].fs]; }
  // V[a][b]: cheapest cost up to event j with option a for event j-1 and option b for event j
  let V = opts[0].map(A => opts[1].map(B => ({ cost: A.c + trans(1, A, B), back: -1 })));
  const backs = [V];
  for (let j = 2; j < E; j++) {
    const ea = events[j - 2], eb = events[j - 1], ec = events[j];
    const mono = ea.ns.length === 1 && eb.ns.length === 1 && ec.ns.length === 1;
    const w = Math.min(gapWeight(eb.t - ea.end, ea.end - ea.t), gapWeight(ec.t - eb.end, eb.end - eb.t));
    const prev = V;
    V = opts[j - 1].map((B, b) => opts[j].map(C => {
      let best = Infinity, bi = 0;
      opts[j - 2].forEach((A, a) => {
        let v = prev[a][b].cost;
        if (mono) v += w * tripleCost(A.fs[0], ea.ns[0], B.fs[0], eb.ns[0], C.fs[0], ec.ns[0], hand);
        if (v < best) { best = v; bi = a; }
      });
      return { cost: best + trans(j, B, C), back: bi };
    }));
    backs.push(V);
  }
  let bb = 0, cc = 0, bestC = Infinity;
  V.forEach((row, b) => row.forEach((x, c) => { if (x.cost < bestC) { bestC = x.cost; bb = b; cc = c; } }));
  const res = new Array(E);
  res[E - 1] = opts[E - 1][cc].fs; res[E - 2] = opts[E - 2][bb].fs;
  for (let j = E - 1; j >= 2; j--) { const a = backs[j - 1][bb][cc].back; res[j - 2] = opts[j - 2][a].fs; cc = bb; bb = a; }
  return res;
}

// Fast chromatic runs (6+ notes in semitone steps, one direction) get the textbook fingering:
// 3 on black keys, thumb on white keys, 2 on the upper (right hand) / lower (left hand) key of E–F and B–C.
function chromatic(ev, hand) {
  for (let i = 0; i < ev.length;) {
    let j = i;
    const dir = i + 1 < ev.length && ev[i].ns.length === 1 && ev[i + 1].ns.length === 1 ? ev[i + 1].ns[0] - ev[i].ns[0] : 0;
    if (Math.abs(dir) === 1) while (j + 1 < ev.length && ev[j + 1].ns.length === 1 && ev[j + 1].ns[0] - ev[j].ns[0] === dir && ev[j + 1].t - ev[j].t < 0.4) j++;
    if (j - i + 1 >= 6) for (let x = i; x <= j; x++) {
      const m = ev[x].ns[0], p = pc(m);
      if (!ev[x].fixed[0]) ev[x].fixed[0] = black(m) ? 3 : hand === 'R' ? (p === 5 || p === 0 ? 2 : 1) : (p === 4 || p === 11 ? 2 : 1);
    }
    i = j + 1;
  }
}

/**
 * steps: [{ t, notes: [{ m, h: 'R'|'L', d (seconds), k0? }] }]
 * fixedOf(k, note) → finger the player already chose (or one printed in the file), else 0
 * returns { "k:midi": finger } for every note (k = step index of the first pass for repeated sections)
 */
export function suggestFingering(steps, fixedOf = () => 0) {
  const res = {};
  for (const hand of ['R', 'L']) {
    const ev = [];
    steps.forEach((s, k) => {
      const ns = s.notes.filter(n => n.h === hand).sort((x, y) => x.m - y.m);
      if (!ns.length || ns.length > 5) return;
      const ends = ns.map(n => s.t + (n.d || 0.25));
      ev.push({ k, t: s.t, end: Math.min(...ends), hold: Math.max(...ends), holdN: ends, ns: ns.map(n => n.m), src: ns, fixed: ns.map(n => fixedOf(k, n) || 0) });
    });
    chromatic(ev, hand);
    const fs = fingerHand(ev, hand);
    ev.forEach((e, j) => e.src.forEach((n, i) => { const key = (n.k0 != null ? n.k0 : e.k) + ':' + n.m; if (!res[key]) res[key] = fs[j][i]; }));
  }
  return res;
}
