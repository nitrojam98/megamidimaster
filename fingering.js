// fingering.js – finger numbers: from the file, your own, or suggested by the app.
// Priority: own (s:'m') > from the file (s:'f') > suggestion (s:'a'). Stored per piece in S.fing as "step:midi" → { f, s }.
import { $, S, store, emit, on, isBlack, noteName, setMsg, armed } from './core.js';
import { osmd, noteheadRect } from './score.js';

export const showFing = () => store.get('showFing', true);
// a repeated note uses the key of its first pass, so it gets the same finger
const fkey = (k, n) => (n.k0 != null ? n.k0 : k) + ':' + n.m;
export function fingerOf(k, n) {
  const e = S.fing[fkey(k, n)];
  if (e && e.s === 'm') return e;
  if (n.fFile) return { f: n.fFile, s: 'f' };
  return e || null;
}
export const hasFingerings = () => Object.keys(S.fing).length > 0;
const dropSource = src => { for (const k of Object.keys(S.fing)) if (S.fing[k].s === src) delete S.fing[k]; };

// ---------- automatic suggestion: cheapest finger sequence per hand (dynamic programming) ----------
// Comfortable spans in semitones for right-hand finger pairs (after Parncutt et al. 1997):
// [minPractical, minComfortable, minRelaxed, maxRelaxed, maxComfortable, maxPractical]
const SPAN = { '1-2': [-5, -3, 1, 5, 8, 10], '1-3': [-4, -2, 3, 7, 10, 12], '1-4': [-3, -1, 5, 9, 12, 14], '1-5': [-1, 1, 7, 10, 13, 15],
  '2-3': [1, 1, 1, 2, 3, 5], '2-4': [1, 1, 3, 4, 5, 7], '2-5': [2, 2, 5, 6, 8, 10], '3-4': [1, 1, 1, 2, 2, 4], '3-5': [1, 1, 3, 4, 5, 7], '4-5': [1, 1, 1, 2, 3, 5] };
function pairCost(f1, a, f2, b, hand) {
  let d = b - a; if (hand === 'L') d = -d;
  if (f1 === f2) return a === b ? 0 : 6 + Math.abs(d);
  if (a === b) return 1.5;
  if (f1 > f2) { [f1, f2] = [f2, f1]; d = -d; }
  const [p0, c0, r0, r1, c1, p1] = SPAN[f1 + '-' + f2], w = f1 === 1 ? 2 : 1;
  let c = 0;
  if (d < c0) c += 2 * (c0 - d); if (d > c1) c += 2 * (d - c1);
  if (d < r0) c += w * (r0 - d); if (d > r1) c += w * (d - r1);
  if (d < p0) c += 10 * (p0 - d); if (d > p1) c += 10 * (d - p1);
  if (d < 0) c += 1.5;                       // thumb passes under / finger crosses over
  if ((f1 === 3 && f2 === 4) || (f1 === 4 && f2 === 5)) c += 0.25; // weak fingers
  return c;
}
function combos(c, hand) { // finger tuples for c notes sorted low -> high
  const out = [], rec = (start, acc) => { if (acc.length === c) { out.push(hand === 'R' ? acc.slice() : acc.slice().reverse()); return; }
    for (let f = start; f <= 5; f++) { acc.push(f); rec(f + 1, acc); acc.pop(); } };
  rec(1, []); return out;
}
export function autoFinger() {
  dropSource('a');
  for (const hand of ['R', 'L']) {
    const ev = [];
    S.steps.forEach((s, k) => { const ns = s.notes.filter(n => n.h === hand).sort((x, y) => x.m - y.m); if (ns.length && ns.length <= 5) ev.push({ k, t: s.t, ns, end: s.t + Math.max(...ns.map(n => n.d)) }); });
    if (!ev.length) continue;
    const states = ev.map(e => {
      const fixed = e.ns.map(n => { const g = fingerOf(e.k, n); return g && g.s !== 'a' ? g.f : 0; });
      let st = combos(e.ns.length, hand).filter(fs => fs.every((f, i) => !fixed[i] || fixed[i] === f));
      if (!st.length) st = [e.ns.map((n, i) => fixed[i] || 1)];
      return st.map(fs => { let c = 0;
        e.ns.forEach((n, i) => { if (isBlack(n.m) && fs[i] === 1) c += 1; if (isBlack(n.m) && fs[i] === 5) c += 0.5; });
        for (let i = 1; i < fs.length; i++) c += 0.5 * pairCost(fs[i - 1], e.ns[i - 1].m, fs[i], e.ns[i].m, hand);
        return { fs, c }; });
    });
    let prev = states[0].map(x => ({ cost: x.c, back: -1 }));
    const backs = [prev];
    for (let j = 1; j < ev.length; j++) {
      const A = ev[j - 1], B = ev[j], gap = B.t - A.end, w = gap > 0.6 ? 0.25 : gap > 0.25 ? 0.6 : 1;
      const cur = states[j].map(sb => {
        let best = Infinity, bi = 0;
        states[j - 1].forEach((sa, ia) => {
          let tc = 0;
          for (let x = 0; x < A.ns.length; x++) for (let y = 0; y < B.ns.length; y++) tc += pairCost(sa.fs[x], A.ns[x].m, sb.fs[y], B.ns[y].m, hand);
          const v = prev[ia].cost + w * tc / (A.ns.length * B.ns.length);
          if (v < best) { best = v; bi = ia; }
        });
        return { cost: best + sb.c, back: bi };
      });
      backs.push(cur); prev = cur;
    }
    let idx = 0; prev.forEach((x, i) => { if (x.cost < prev[idx].cost) idx = i; });
    for (let j = ev.length - 1; j >= 0; j--) {
      const fs = states[j][idx].fs;
      ev[j].ns.forEach((n, i) => { const key = fkey(ev[j].k, n); if (!S.fing[key] && !n.fFile) S.fing[key] = { f: fs[i], s: 'a' }; });
      idx = backs[j][idx].back;
    }
  }
  emit('fing-changed');
}

// ---------- numbers drawn over the sheet ----------
let fingPos = [];
export const getFingPos = () => fingPos;
export function drawFingerOverlay() {
  const L = $('fingLayer'); fingPos = [];
  if (S.kind !== 'xml' || !osmd || !osmd.Sheet || !S.steps.length) { L.innerHTML = ''; return; }
  const wrap = $('sheetWrap'), wr = wrap.getBoundingClientRect(), html = [], show = showFing();
  S.steps.forEach((s, k) => {
    for (const n of s.notes) {
      if (n.k0 != null && n.k0 !== k) continue;        // repeated pass: same printed note, already labelled
      const r = n.srcs && noteheadRect(n.srcs[0]); if (!r || !r.width) continue;
      const x = r.left - wr.left + wrap.scrollLeft + r.width / 2, y = r.top - wr.top + wrap.scrollTop + r.height / 2;
      fingPos.push({ k, n, x, y, h: r.height });
      const fg = show ? fingerOf(k, n) : null; if (!fg) continue;
      const chord = s.notes.filter(o => o.h === n.h).length > 1;
      const cls = fg.s + (chord ? ' left' : n.h === 'L' ? ' below' : '');
      const px = chord ? x - r.width / 2 - 2 : n.h === 'R' ? x - r.width * 0.3 : x, py = chord ? y : n.h === 'L' ? y + r.height / 2 + 3 : y - r.height / 2 - 3;
      html.push(`<span class="${cls}" style="left:${px.toFixed(1)}px;top:${py.toFixed(1)}px">${fg.f}</span>`);
    }
  });
  if (editSel) { const p = fingPos.find(q => q.k === editSel.k && q.n.m === editSel.m); if (p) html.push(`<i class="sel" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px"></i>`); }
  L.innerHTML = html.join('');
  if (editSel) placeQuick();
}

// ---------- quick entry: tap a note on the sheet → small 1–5 bar next to it; after a finger the next note of that hand is selected ----------
export const tapOn = () => store.get('tapFing', true);
let editSel = null;
const isOpen = () => !!editSel;
export function closeQuick() { if (!editSel) return; editSel = null; $('fquick').hidden = true; if (S.kind === 'xml') drawFingerOverlay(); }
function placeQuick() {
  const box = $('fquick'), p = editSel && fingPos.find(q => q.k === editSel.k && q.n.m === editSel.m);
  if (!p) { box.hidden = true; return; }
  const fg = fingerOf(p.k, p.n);
  $('fqName').textContent = noteName(p.n.m) + (p.n.h === 'R' ? ' r' : ' l');
  box.querySelectorAll('button[data-f]').forEach(b => b.classList.toggle('on', !!fg && +b.dataset.f === fg.f && fg.s !== 'a'));
  box.hidden = false;
  const wrap = $('sheetWrap'), w = box.offsetWidth, h = box.offsetHeight, gap = Math.max(18, p.h);
  let x = Math.min(Math.max(p.x - w / 2, wrap.scrollLeft + 4), wrap.scrollLeft + wrap.clientWidth - w - 4);
  // right hand: bar above the note, left hand: below (so it does not hide the other staff) – flip when there is no room
  let y = p.n.h === 'R' ? p.y - gap - h : p.y + gap;
  if (y < wrap.scrollTop + 4) y = p.y + gap;
  if (y + h > wrap.scrollTop + wrap.clientHeight - 4) y = p.y - gap - h;
  box.style.left = x + 'px'; box.style.top = y + 'px';
  const top = Math.min(y, p.y - gap), bot = Math.max(y + h, p.y + gap);
  if (top < wrap.scrollTop || bot > wrap.scrollTop + wrap.clientHeight) wrap.scrollTo({ top: Math.max(0, (top + bot) / 2 - wrap.clientHeight / 2), behavior: 'smooth' });
}
function selectNote(p) { editSel = { k: p.k, m: p.n.m, h: p.n.h }; drawFingerOverlay(); }
function setEditFinger(f) {
  if (!editSel) return;
  const key = editSel.k + ':' + editSel.m;           // editSel.k is always the first pass (see overlay)
  if (f) S.fing[key] = { f, s: 'm' }; else delete S.fing[key];
  if (!showFing()) { store.set('showFing', true); $('fShow').checked = true; }
  if (Object.values(S.fing).some(e => e.s === 'a')) autoFinger(); else emit('fing-changed');   // suggestions adapt to your entries
  if (!f) { drawFingerOverlay(); return; }                                                      // delete: stay on this note
  const order = fingPos.filter(q => q.n.h === editSel.h).sort((a, b) => a.k - b.k || (editSel.h === 'R' ? a.n.m - b.n.m : b.n.m - a.n.m));
  const nx = order[order.findIndex(q => q.k === editSel.k && q.n.m === editSel.m) + 1];
  if (nx) selectNote(nx); else { closeQuick(); setMsg('Letzte Note dieser Hand erreicht.', 'ok'); }
}
function noteAt(e, r = 30) {
  const wrap = $('sheetWrap'), wr = wrap.getBoundingClientRect(), x = e.clientX - wr.left + wrap.scrollLeft, y = e.clientY - wr.top + wrap.scrollTop;
  let best = null, bd = r * r;
  for (const p of fingPos) { const d = (p.x - x) ** 2 + ((p.y - y) * 1.3) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}

// ---------- dialog ----------
function fingStats() {
  let tot = 0, f = 0, m = 0, a = 0;
  S.steps.forEach((s, k) => s.notes.forEach(n => { if (n.k0 != null && n.k0 !== k) return; tot++; const g = fingerOf(k, n); if (!g) return; if (g.s === 'f') f++; else if (g.s === 'm') m++; else a++; }));
  $('fingInfo').textContent = tot ? `${tot} Noten: ${f} aus der Datei, ${m} eigene, ${a} Vorschläge, ${tot - f - m - a} ohne Fingersatz.` : '';
}
export function openFingDialog() { closeQuick(); $('fShow').checked = showFing(); $('fTap').checked = tapOn(); $('fAutoNew').checked = store.get('autoNew', true); fingStats(); $('fingDlg').showModal(); }

export function initFingering() {
  // a short tap (not a scroll) on a note opens the bar; a tap next to the notes closes it
  let down = null;
  $('sheetWrap').addEventListener('pointerdown', e => { down = e.target.closest('#fquick,.zoom') ? null : { x: e.clientX, y: e.clientY, t: performance.now() }; });
  $('sheetWrap').addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || performance.now() - d.t > 600) return;
    if (!tapOn() || S.playing || S.kind !== 'xml' || document.body.classList.contains('picking')) return;
    const p = noteAt(e);
    if (p) selectNote(p); else closeQuick();
  });
  $('fquick').addEventListener('pointerdown', e => e.stopPropagation());
  $('fquick').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'fqClose') closeQuick(); else setEditFinger(+b.dataset.f); };
  addEventListener('keydown', e => {
    if (!isOpen() || document.querySelector('dialog[open]')) return;
    if (/^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); setEditFinger(+e.key); }
    else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { e.preventDefault(); setEditFinger(0); }
    else if (e.key === 'Escape') closeQuick();
  }, true);
  on('playing', v => { if (v) closeQuick(); });
  $('fingClose').onclick = () => $('fingDlg').close();
  $('fShow').onchange = e => { store.set('showFing', e.target.checked); drawFingerOverlay(); };
  $('fAutoNew').onchange = e => store.set('autoNew', e.target.checked);
  $('fAuto').onclick = () => { if (!S.steps.length) return; store.set('showFing', true); $('fShow').checked = true; autoFinger(); drawFingerOverlay(); fingStats(); };
  $('fClrAuto').onclick = () => { dropSource('a'); emit('fing-changed'); drawFingerOverlay(); fingStats(); };
  $('fClrMan').onclick = e => armed(e.currentTarget, 'Wirklich alle eigenen entfernen?', () => { dropSource('m'); emit('fing-changed'); drawFingerOverlay(); fingStats(); });
  $('fTap').onchange = e => { store.set('tapFing', e.target.checked); if (!e.target.checked) closeQuick(); };
  on('loaded', () => { closeQuick(); requestAnimationFrame(drawFingerOverlay); });
  on('rendered', drawFingerOverlay);
}
