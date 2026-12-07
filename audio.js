// audio.js – piano sound: recorded grand-piano samples (loaded on demand, then cached), a simple synth fallback,
// and exact scheduling on the audio clock so playback stays in time even when the screen stutters.
import { $, store } from './core.js';

let ac = null, master = null;
export function audio() {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      master = ac.createGain(); master.gain.value = 0.9; master.connect(comp); comp.connect(ac.destination);
    } catch (e) { ac = null; }
  }
  if (ac && ac.state === 'suspended') ac.resume();
  return ac;
}
export const now = () => (ac ? ac.currentTime : performance.now() / 1000);

/** Audio-clock time that is audible right now (Android adds 50–300 ms of output delay). */
export function audibleTime() {
  if (!ac) return now();
  try { const ts = ac.getOutputTimestamp && ac.getOutputTimestamp(); if (ts && ts.contextTime > 0) return ts.contextTime; } catch (e) {}
  return ac.currentTime - (ac.outputLatency || ac.baseLatency || 0);
}

const SAMPLE_URL = 'https://cdn.jsdelivr.net/npm/tonejs-instrument-piano-mp3@1.1.2/';
const EN = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const buffers = new Map(), loading = new Map(), failed = new Map();
export const sampleCount = () => buffers.size;
// samples exist on C, D#, F#, A of octaves 1–7 and C8; other notes are pitched from the nearest one
const sampleBase = m => Math.max(24, Math.min(108, Math.round(m / 3) * 3));

function loadSample(b) {
  if (buffers.has(b)) return Promise.resolve();
  if (loading.has(b)) return loading.get(b);
  if (failed.has(b) && Date.now() - failed.get(b) < 30000) return Promise.resolve();
  const a = audio(); if (!a) return Promise.resolve();
  const p = fetch(SAMPLE_URL + EN[b % 12] + (Math.floor(b / 12) - 1) + '.mp3')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(ab => a.decodeAudioData(ab)).then(buf => { buffers.set(b, buf); updateSoundInfo(); })
    .catch(() => { loading.delete(b); failed.set(b, Date.now()); });
  loading.set(b, p); return p;
}
export function preloadRange(lo, hi) {
  if (store.get('sound', 'piano') !== 'piano' || !ac || !isFinite(lo)) return;
  const want = new Set(); for (let m = lo; m <= hi; m++) want.add(sampleBase(m));
  [...want].sort((x, y) => Math.abs(x - 64) - Math.abs(y - 64)).reduce((pr, b) => pr.then(() => loadSample(b)), Promise.resolve());
}

// sources that start in the future, so a pause can silence them
let pending = [];
function track(src, start) { pending.push({ src, start }); src.onended = () => { pending = pending.filter(p => p.src !== src); }; }
export const pendingCount = () => pending.filter(p => p.start > now() + 0.005).length;
export function cancelScheduled() {
  const t = now();
  for (const p of pending) if (p.start > t + 0.005) { try { p.src.stop(); } catch (e) {} }
  pending = pending.filter(p => p.start <= t + 0.005);
}

function synth(a, m, dur, vol, when) {
  const f = 440 * Math.pow(2, (m - 69) / 12), g = a.createGain(), len = Math.max(0.3, dur);
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(vol, when + 0.01); g.gain.exponentialRampToValueAtTime(0.001, when + len + 0.6);
  g.connect(master);
  [[1, 'triangle', 1], [2, 'sine', 0.35], [3, 'sine', 0.12]].forEach(([h, ty, v]) => {
    const o = a.createOscillator(), og = a.createGain(); o.type = ty; o.frequency.value = f * h; og.gain.value = v;
    o.connect(og); og.connect(g); o.start(when); o.stop(when + len + 0.7); track(o, when);
  });
}

/** Play MIDI note m for dur seconds; when = audio-clock start time (0 = now). */
export function tone(m, dur = 0.6, vol = 0.18, when = 0) {
  const mode = store.get('sound', 'piano'); if (mode === 'off') return;
  const a = audio(); if (!a) return;
  const t = Math.max(a.currentTime, when || 0);
  if (mode === 'piano') {
    const b = sampleBase(m), buf = buffers.get(b);
    if (buf) {
      const src = a.createBufferSource(), g = a.createGain(), len = Math.max(0.25, dur);
      src.buffer = buf; src.playbackRate.value = Math.pow(2, (m - b) / 12);
      g.gain.setValueAtTime(Math.min(1, vol * 4.2), t);
      g.gain.setTargetAtTime(0, t + len, 0.12);          // damper falls when the note ends
      src.connect(g); g.connect(master); src.start(t); src.stop(t + len + 1); track(src, t);
      return;
    }
    loadSample(b);                                        // not loaded yet: simple tone this once
  }
  synth(a, m, dur, vol, t);
}

/** Metronome tick at audio-clock time `when`; the first beat of a bar is higher. */
export function click(when, accent) {
  const a = audio(); if (!a) return;
  const t = Math.max(a.currentTime, when), o = a.createOscillator(), g = a.createGain();
  o.type = 'square'; o.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(accent ? 0.22 : 0.14, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.06); track(o, t);
}

export function updateSoundInfo() {
  const el = $('soundInfo'); if (!el) return;
  const mode = store.get('sound', 'piano');
  el.textContent = mode === 'piano' ? (buffers.size ? buffers.size + ' Klavier-Samples geladen.' : 'Klavier-Samples werden beim ersten Ton geladen (Internet nötig, danach offline verfügbar).') : '';
}
