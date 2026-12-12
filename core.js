// core.js – shared state, settings, small helpers and a tiny event hub.
// Every other module imports from here; this module imports nothing.

export const APP_VERSION = '3.6 (2026-12-12)';

export const $ = id => document.getElementById(id);

// German note names (H = B natural, B = B flat)
export const NAMES = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'B', 'H'];
export const isBlack = m => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
export const noteName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);

export const esc = v => String(v == null ? '' : v)
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The practice state of the open piece.
 * steps: [{ t, te, notes: [{ m, d, h, srcs, fFile, k0 }], hit: Set, done, jump }]
 *   t  = time in seconds at 100 % tempo, te = OSMD enrolled timestamp (whole notes, counts through repeats)
 *   m  = MIDI note, d = duration in seconds, h = 'R' | 'L', srcs = OSMD notes, k0 = first pass of a repeated note
 */
export const S = {
  steps: [], measures: [], i: 0, pos: 0, playing: false, finished: false,
  mode: 'wait', hand: 'both', tempo: 0.7, bpm: 100, kind: 'xml', lo: 48, hi: 84,
  hits: 0, errors: 0, misses: 0, pressed: new Map(), flash: new Map(), fing: {}
};

// settings in localStorage (prefix kept from version 1 so nothing is lost)
export const store = {
  get(k, d) { try { const v = localStorage.getItem('kp_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('kp_' + k, JSON.stringify(v)); } catch (e) {} }
};

// event hub: modules announce things ('loaded', 'rendered', 'fing-changed', 'finished', …) without importing each other
const handlers = {};
export const on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
export const emit = (ev, ...a) => (handlers[ev] || []).forEach(fn => { try { fn(...a); } catch (e) { console.error(ev, e); } });

// status line (and the floating message when only the sheet is visible)
let fmT = 0;
export function setMsg(t, cls) {
  const m = $('msg'); m.textContent = t; m.className = cls || '';
  if (document.body.classList.contains('focus') || $('main').dataset.view === 'sheet') {
    const f = $('fmsg'); f.textContent = t; f.className = 'show ' + (cls || '');
    clearTimeout(fmT); fmT = setTimeout(() => f.className = '', cls === 'bad' ? 3500 : 2200);
  }
}
export function setPlayLabel(t) { $('playBtn').textContent = t; $('fPlay').textContent = t; emit('playing', t === 'Pause'); }

// segmented buttons: <div class="seg"><button data-v="…">
export function seg(id, val, fn) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => {
    b.setAttribute('aria-pressed', b.dataset.v === val);
    b.onclick = () => { el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); fn(b.dataset.v); };
  });
}
export const setSeg = (id, val) => $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === val));

// "tap twice to confirm" for destructive buttons
export function armed(btn, question, action) {
  if (!btn.classList.contains('armed')) {
    const txt = btn.textContent; btn.classList.add('armed'); btn.textContent = question;
    setTimeout(() => { btn.classList.remove('armed'); btn.textContent = txt; }, 3000);
    return;
  }
  action();
}
