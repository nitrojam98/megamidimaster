// draw.js – the falling notes and the keyboard (two canvases).
import { $, S, NAMES, isBlack, noteName } from './core.js';
import { reqNotes, ARP_GAP } from './practice.js';
import { fingerOf, showFing } from './fingering.js';
import { chordsOn } from './chords.js';

const fall = $('fall'), keys = $('keys');
let fx, kx, dpr = 1;
export const getDpr = () => dpr;

export function sizeCanvases() {
  dpr = Math.min(2, devicePixelRatio || 1);
  for (const c of [fall, keys]) { const r = c.getBoundingClientRect(); c.width = Math.max(1, r.width * dpr); c.height = Math.max(1, r.height * dpr); }
  fx = fall.getContext('2d'); kx = keys.getContext('2d');
}

/** x-position and width of every key in the visible range. */
export function layout(W) {
  const whites = []; for (let m = S.lo; m <= S.hi; m++) if (!isBlack(m)) whites.push(m);
  const ww = W / whites.length, bw = ww * 0.62, pos = {};
  whites.forEach((m, i) => pos[m] = { x: i * ww, w: ww, b: false });
  for (let m = S.lo; m <= S.hi; m++) if (isBlack(m) && pos[m - 1]) pos[m] = { x: pos[m - 1].x + ww - bw / 2, w: bw, b: true };
  return pos;
}
function rr(c, x, y, w, h, r) {
  w = Math.max(0.1, w); h = Math.max(0.1, h); r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

function drawFall() {
  if (!fx) return;
  const W = fall.width, H = fall.height, P = layout(W), pps = 150 * dpr / Math.max(0.35, S.tempo) * 0.7;   // pixels per score second
  const yOf = t => H - (t - S.pos) * pps;
  fx.clearRect(0, 0, W, H);
  fx.fillStyle = 'rgba(255,255,255,0.035)';                                  // a lane at every C
  for (let m = S.lo; m <= S.hi; m++) if (m % 12 === 0 && P[m]) fx.fillRect(P[m].x, 0, dpr, H);
  fx.strokeStyle = 'rgba(255,255,255,0.10)'; fx.lineWidth = dpr;              // bar lines
  for (const t of S.measures) { const y = yOf(t); if (y < -2 || y > H + 2) continue; fx.beginPath(); fx.moveTo(0, y); fx.lineTo(W, y); fx.stroke(); }
  if (S.loop.on && S.steps[S.loop.a]) {                                         // the passage being looped
    const y1 = yOf(S.steps[S.loop.a].t), y2 = yOf(S.loop.end);
    fx.fillStyle = 'rgba(255,154,60,0.07)'; fx.fillRect(0, y2, W, y1 - y2);
    fx.fillStyle = '#ff9a3c'; fx.font = `600 ${12 * dpr}px Figtree,sans-serif`; fx.textAlign = 'right';
    for (const [y, txt] of [[y1, '🔁 Anfang T. ' + S.loop.from], [y2, 'Ende T. ' + S.loop.to]]) { if (y < -2 || y > H + 2) continue; fx.fillRect(0, y - dpr, W, 2 * dpr); fx.fillText(txt, W - 8 * dpr, y - 6 * dpr); }
  }
  fx.setLineDash([8 * dpr, 6 * dpr]); fx.strokeStyle = '#ff9a3c'; fx.lineWidth = 2 * dpr; fx.fillStyle = '#ff9a3c';   // repeat jumps
  fx.font = `600 ${12 * dpr}px Figtree,sans-serif`; fx.textAlign = 'left';
  for (const st of S.steps) if (st.jump) { const y = yOf(st.t); if (y < -2 || y > H + 2) continue; fx.beginPath(); fx.moveTo(0, y); fx.lineTo(W, y); fx.stroke(); fx.fillText('↩ Wiederholung', 8 * dpr, y - 5 * dpr); }
  fx.setLineDash([]);
  if (chordsOn() && S.chords) {                                                   // chord names where they change
    fx.font = `800 ${14 * dpr}px Figtree,sans-serif`; fx.textAlign = 'left';
    let last = '';
    for (const c of S.chords) {
      const y = yOf(c.t), same = c.name === last; last = c.name;
      if (same || y < -20 || y > H + 2) continue;
      const w = fx.measureText(c.name).width + 12 * dpr;
      fx.fillStyle = 'rgba(169,222,252,0.14)'; rr(fx, 6 * dpr, y - 22 * dpr, w, 20 * dpr, 6 * dpr); fx.fill();
      fx.fillStyle = '#a9defc'; fx.fillText(c.name, 12 * dpr, y - 7 * dpr);
    }
  }
  const cur = S.mode === 'wait' ? S.steps[S.i] : null, fing = showFing();
  for (let k = 0; k < S.steps.length; k++) {
    const s = S.steps[k], y0 = yOf(s.t);
    if (y0 < -50 * dpr) break;
    (s.graces || []).forEach((g, i, gs) => {
      const p = P[g.m]; if (!p) return;
      const y = y0 + (gs.length - i) * 0.065 * S.tempo * pps;
      fx.globalAlpha = 0.75; fx.fillStyle = g.h === 'R' ? '#3fb6ff' : '#ff9a3c';
      rr(fx, p.x + p.w * 0.3, y - 5 * dpr, p.w * 0.4, 5 * dpr, 2 * dpr); fx.fill(); fx.globalAlpha = 1;
    });
    for (const n of s.notes) {
      const p = P[n.m]; if (!p) continue;
      const roll = (n.arp || 0) * ARP_GAP * S.tempo * pps;          // rolled chord: each note starts a little later
      const h = Math.max(6 * dpr, n.d * pps - 3 * dpr - roll), y = y0 - roll - h;
      if (y > H) continue;
      const inLoop = !S.loop.on || (k >= S.loop.a && k <= S.loop.b);
      const active = inLoop && (S.hand === 'both' || n.h === S.hand);
      fx.globalAlpha = active ? 1 : 0.28;
      fx.fillStyle = s.hit.has(n.m) ? '#35d07f' : n.h === 'R' ? '#3fb6ff' : '#ff9a3c';
      rr(fx, p.x + 1.5 * dpr, y, p.w - 3 * dpr, h, 5 * dpr); fx.fill();
      if (s === cur && active && !s.hit.has(n.m)) { fx.strokeStyle = '#fff'; fx.lineWidth = 2 * dpr; fx.stroke(); }
      if (p.w > 16 * dpr && h > 16 * dpr) {
        const fg = fing ? fingerOf(k, n) : null;
        fx.fillStyle = 'rgba(0,0,0,.55)'; fx.font = `600 ${Math.min(13, p.w / dpr * 0.5) * dpr}px Figtree,sans-serif`; fx.textAlign = 'center';
        fx.fillText(fg ? String(fg.f) : NAMES[n.m % 12], p.x + p.w / 2, y + h - 5 * dpr);
      }
    }
  }
  fx.globalAlpha = 1;
}

function drawKeys() {
  if (!kx) return;
  const W = keys.width, H = keys.height, P = layout(W), t = performance.now(), cur = S.steps[S.i];
  const want = new Map(), wantF = new Map(), fing = showFing();
  if (cur && S.mode !== 'listen' && (S.mode === 'wait' || S.playing))
    reqNotes(cur).forEach(n => { if (cur.hit.has(n.m)) return; want.set(n.m, n.h); const fg = fing ? fingerOf(S.i, n) : null; if (fg) wantF.set(n.m, fg.f); });
  const state = m => { const f = S.flash.get(m); return f && t - f < 450 ? 'bad' : S.pressed.get(m); };
  const fillFor = (m, black) => {
    const st = state(m);
    if (st === 'ok') return '#35d07f'; if (st === 'bad') return '#ff4d5e'; if (st === 'neutral') return '#8fa3bf';
    if (want.has(m)) return want.get(m) === 'R' ? (black ? '#1f88c8' : '#a9defc') : (black ? '#c76a17' : '#ffd0a3');
    return black ? '#16181d' : '#fbfaf6';
  };
  kx.clearRect(0, 0, W, H);
  for (let m = S.lo; m <= S.hi; m++) {
    const p = P[m]; if (!p || p.b) continue;
    kx.fillStyle = fillFor(m, false); kx.fillRect(p.x + 0.5 * dpr, 0, p.w - dpr, H - 2 * dpr);
    kx.fillStyle = 'rgba(0,0,0,.25)'; kx.fillRect(p.x + p.w - dpr, 0, dpr, H);
    if (m % 12 === 0 && p.w > 12 * dpr) { kx.fillStyle = '#6b7280'; kx.font = `600 ${Math.min(12, p.w / dpr * 0.45) * dpr}px Figtree,sans-serif`; kx.textAlign = 'center'; kx.fillText(noteName(m), p.x + p.w / 2, H - 9 * dpr); }
  }
  for (let m = S.lo; m <= S.hi; m++) { const p = P[m]; if (!p || !p.b) continue; kx.fillStyle = fillFor(m, true); rr(kx, p.x, 0, p.w, H * 0.62, 3 * dpr); kx.fill(); }
  for (const [m, f] of wantF) {     // finger number on the key to play next
    const p = P[m]; if (!p) continue;
    const r = Math.min(p.w * (p.b ? 0.48 : 0.36), 16 * dpr), cx = p.x + p.w / 2, cy = p.b ? H * 0.62 - r - 4 * dpr : H * 0.8;
    kx.fillStyle = want.get(m) === 'R' ? '#0d5f93' : '#8a4609'; kx.beginPath(); kx.arc(cx, cy, r, 0, Math.PI * 2); kx.fill();
    kx.fillStyle = '#fff'; kx.font = `800 ${r * 1.25}px Figtree,sans-serif`; kx.textAlign = 'center'; kx.textBaseline = 'middle'; kx.fillText(String(f), cx, cy + r * 0.05); kx.textBaseline = 'alphabetic';
  }
}

export function draw() { try { drawFall(); drawKeys(); } catch (e) { console.error(e); } }

/** Which key is under a pointer event on the keyboard canvas? */
export function keyAt(ev) {
  const r = keys.getBoundingClientRect(), x = (ev.clientX - r.left) * dpr, y = (ev.clientY - r.top) * dpr, P = layout(keys.width);
  if (y < keys.height * 0.62) for (let m = S.lo; m <= S.hi; m++) { const p = P[m]; if (p && p.b && x >= p.x && x <= p.x + p.w) return m; }
  for (let m = S.lo; m <= S.hi; m++) { const p = P[m]; if (p && !p.b && x >= p.x && x <= p.x + p.w) return m; }
  return null;
}

export function initDraw() {
  sizeCanvases();
  new ResizeObserver(sizeCanvases).observe($('fallWrap')); new ResizeObserver(sizeCanvases).observe($('keysWrap'));
}
