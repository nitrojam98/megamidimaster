// ui.js – the top bar, its two drop-down panels, views, paper colour, full screen and app installation.
import { $, S, store, on, emit, seg, setSeg, setMsg } from './core.js';
import { audio, preloadRange, updateSoundInfo } from './audio.js';
import { restart, togglePlay, setTempo, setMode, setHand, setLoop, barRange } from './practice.js';
import { applyZoom, measureBoxes, osmd, rerender } from './score.js';
import { chordsOn } from './chords.js';
import { sizeCanvases } from './draw.js';
import { openFingDialog } from './fingering.js';

// ---------- views: both / sheet / fall ----------
export function setView(v, remember = false) {
  $('main').dataset.view = v; setSeg('viewSeg', v);
  if (remember) store.set('view', v);
  setTimeout(sizeCanvases, 280);
}

// ---------- drop-down panels ----------
const POPS = [['popPract', 'practBtn'], ['popView', 'viewBtn']];
export function closePops() { for (const [p, b] of POPS) { $(p).hidden = true; $(b).setAttribute('aria-expanded', 'false'); } }
function togglePop(pid, bid) {
  const p = $(pid), b = $(bid), wasOpen = !p.hidden; closePops(); if (wasOpen) return;
  p.hidden = false; b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(); p.style.top = (r.bottom + 6) + 'px';
  p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.right - p.offsetWidth)) + 'px';
}
function practLabel() {
  $('practLbl').textContent = ({ wait: 'Warten', tempo: 'Im Tempo', listen: 'Anhören' })[S.mode] + ' · ' +
    ({ both: 'Beide', R: 'Rechts', L: 'Links' })[S.hand] + ' · ' + Math.round(S.tempo * 100) + ' %';
}

// ---------- passage loop: bars from–to, chosen by number or by tapping the sheet ----------
const clampBar = v => { const [lo, hi] = barRange(); return Math.max(lo, Math.min(hi, Math.round(+v || lo))); };
function showLoop() {
  const L = S.loop, txt = 'T. ' + L.from + '–' + L.to;
  for (const [id, v] of [['lpFrom', L.from], ['lpTo', L.to]]) if (document.activeElement !== $(id)) $(id).value = v;   // never overwrite what you are typing
  $('lpToggle').textContent = L.on ? '■ Loop beenden' : '🔁 Loop starten';
  for (const [chip, lbl] of [['loopChip', 'loopLbl'], ['fLoop', 'fLoopLbl']]) { $(chip).hidden = !L.on; $(lbl).textContent = txt; }
  drawLoopLayer();
}
/** Orange boxes over the looped bars (blue while picking). */
function drawLoopLayer() {
  const lay = $('loopLayer'), L = S.loop;
  let mis = null, cls = '';
  if (picking) { mis = new Set([picking.mi]); cls = 'pick'; }
  else if (L.on && S.steps.length) { mis = new Set(); for (let k = L.a; k <= L.b; k++) mis.add(S.steps[k].mi); }
  lay.innerHTML = mis ? measureBoxes().filter(b => mis.has(b.mi)).map(b => `<i class="${cls}" style="left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w.toFixed(1)}px;height:${b.h.toFixed(1)}px"></i>`).join('') : '';
}
const applyInputs = on => {
  const f = clampBar($('lpFrom').value), t = clampBar($('lpTo').value);
  if (on || S.loop.on) setLoop(true, f, t); else { S.loop.from = f; S.loop.to = t; }
};
let picking = null;   // null, or { stage: 1|2, mi, bar }
function startPick() {
  if (S.kind !== 'xml') { setMsg('Antippen geht bei Stücken mit Notenblatt – bei MIDI bitte die Taktnummern eingeben.', 'bad'); return; }
  closePops(); if ($('main').dataset.view === 'fall') setView('both');
  picking = { stage: 1 }; document.body.classList.add('picking');
  setMsg('☝ Tippe auf den ERSTEN Takt der Passage.', 'ok');
}
function pickAt(e) {
  const wrap = $('sheetWrap'), wr = wrap.getBoundingClientRect(), x = e.clientX - wr.left + wrap.scrollLeft, y = e.clientY - wr.top + wrap.scrollTop;
  const boxes = measureBoxes(); if (!boxes.length) return;
  const dist = b => Math.max(0, b.x - x, x - b.x - b.w) ** 2 + Math.max(0, b.y - y, y - b.y - b.h) ** 2;
  const b = boxes.reduce((p, c) => dist(c) < dist(p) ? c : p);
  if (picking.stage === 1) { picking = { stage: 2, mi: b.mi, bar: b.bar }; drawLoopLayer(); setMsg('Takt ' + b.bar + ' – jetzt den LETZTEN Takt antippen.', 'ok'); return; }
  const from = picking.bar; picking = null; document.body.classList.remove('picking');
  setLoop(true, from, b.bar);
}

// ---------- full screen: only the sheet ----------
function enterFocus() {
  document.body.classList.add('focus');
  try { const d = document.documentElement; if (!document.fullscreenElement && d.requestFullscreen) d.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } catch (e) {}
  setTimeout(() => { sizeCanvases(); applyZoom(); }, 400);
}
function exitFocus() {
  document.body.classList.remove('focus'); $('fmsg').className = '';
  try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) {}
  setTimeout(() => { sizeCanvases(); applyZoom(); }, 400);
}

export function initUi() {
  // practice panel
  seg('modeSeg', S.mode, v => { setMode(v); practLabel(); setMsg(v === 'wait' ? 'Wartemodus: das Stück wartet, bis du richtig spielst.' : v === 'tempo' ? 'Im Tempo: drück Start und spiel mit.' : 'Anhören: drück Start.'); });
  seg('handSeg', S.hand, v => { setHand(v); practLabel(); });
  const tempoInput = $('tempo');
  const showTempo = () => { tempoInput.value = Math.round(S.tempo * 100); $('tempoVal').textContent = Math.round(S.tempo * 100) + ' %'; practLabel(); };
  tempoInput.value = Math.round(S.tempo * 100);
  tempoInput.oninput = () => { setTempo(+tempoInput.value); showTempo(); };
  const step = d => { tempoInput.value = Math.max(25, Math.min(150, +tempoInput.value + d)); tempoInput.oninput(); };
  $('tDown').onclick = () => step(-5); $('tUp').onclick = () => step(5);
  showTempo();
  // passage loop and metronome
  const nudge = (id, d) => { $(id).value = clampBar(+$(id).value + d); applyInputs(false); drawLoopLayer(); };
  $('lpFromDn').onclick = () => nudge('lpFrom', -1); $('lpFromUp').onclick = () => nudge('lpFrom', 1);
  $('lpToDn').onclick = () => nudge('lpTo', -1); $('lpToUp').onclick = () => nudge('lpTo', 1);
  $('lpFrom').onchange = $('lpTo').onchange = () => applyInputs(false);
  $('lpToggle').onclick = () => { if (S.loop.on) setLoop(false); else applyInputs(true); };
  $('lpPick').onclick = startPick;
  $('loopChip').onclick = $('fLoop').onclick = () => setLoop(false);
  $('lpUp').checked = S.loop.up; $('lpUp').onchange = e => { S.loop.up = e.target.checked; store.set('loopUp', S.loop.up); };
  $('metro').checked = store.get('metro', false); $('metro').onchange = e => { store.set('metro', e.target.checked); audio(); };
  $('countIn').checked = store.get('countIn', true); $('countIn').onchange = e => store.set('countIn', e.target.checked);
  $('sheetWrap').addEventListener('pointerdown', e => { if (picking && !e.target.closest('.zoom')) { e.stopPropagation(); pickAt(e); } }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape' && picking) { picking = null; document.body.classList.remove('picking'); drawLoopLayer(); setMsg('Auswahl abgebrochen.'); } });
  on('loop-changed', showLoop); on('rendered', drawLoopLayer); on('loaded', () => { picking = null; document.body.classList.remove('picking'); requestAnimationFrame(showLoop); });
  on('tempo-changed', showTempo);
  // swing eighths: automatic (when the score says "Swing"/"Shuffle"), always or never – the piece is read again
  seg('swingSeg', store.get('swing', 'auto'), v => { store.set('swing', v); emit('reload'); });
  const swingHint = () => { $('swingHint').textContent = S.kind !== 'xml' ? '' : S.swingFound ? '„Swing“ steht in den Noten' + (S.swing ? ' – Achtel werden geswingt' : '') : (S.swing ? 'Achtel werden geswingt' : 'gerade Achtel'); };
  on('loaded', swingHint);
  // chord names
  const chordHint = () => { $('chordHint').textContent = !S.chords || !S.chords.length ? '' : S.chordsPrinted ? 'aus den Noten' : 'ermittelt (blau)'; };
  seg('chordSeg', chordsOn() ? 'on' : 'off', v => {
    store.set('chords', v === 'on');
    if (osmd && S.kind === 'xml') { osmd.EngravingRules.RenderChordSymbols = v === 'on'; if (S.chordsPrinted) { try { osmd.updateGraphic(); } catch (e) {} rerender(); } }
    emit('chords-toggled');
  });
  on('loaded', () => requestAnimationFrame(chordHint));
  // view panel
  seg('viewSeg', store.get('view', 'both'), v => setView(v, true));
  setView(store.get('view', 'both'));
  const setPaper = v => { document.documentElement.dataset.paper = v; store.set('paper', v); };
  setPaper(store.get('paper', 'ivory')); seg('paperSeg', store.get('paper', 'ivory'), setPaper);
  $('soundSel').value = store.get('sound', 'piano');
  $('soundSel').onchange = e => {
    store.set('sound', e.target.value); audio();
    if (e.target.value === 'piano' && S.steps.length) { const ms = S.steps.flatMap(s => s.notes.map(n => n.m)); preloadRange(Math.min(...ms), Math.max(...ms)); }
    updateSoundInfo();
  };
  $('fingBtn').onclick = () => { closePops(); openFingDialog(); };
  $('practBtn').onclick = () => togglePop('popPract', 'practBtn');
  $('viewBtn').onclick = () => togglePop('popView', 'viewBtn');
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.pop, #practBtn, #viewBtn')) closePops(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') closePops(); });
  addEventListener('resize', closePops);
  // play controls
  const again = () => { restart(); setMsg('Von vorn.'); };
  $('playBtn').onclick = togglePlay; $('fPlay').onclick = togglePlay;
  $('restartBtn').onclick = again; $('fRestart').onclick = again;
  $('doneClose').onclick = () => $('doneDlg').close();
  $('doneAgain').onclick = () => { $('doneDlg').close(); restart(); if (S.mode !== 'wait') togglePlay(); };
  // full screen
  $('focusBtn').onclick = enterFocus; $('fExit').onclick = exitFocus;
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('focus') && !document.querySelector('dialog[open]')) exitFocus(); });
  // MIDI pieces have no sheet: show the falling notes for them, your chosen view for MusicXML
  on('loaded', () => setView(S.kind === 'midi' ? 'fall' : store.get('view', 'both')));
  on('view', v => setView(v, true));
  // app installation (PWA)
  let installEv = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; $('installBtn').hidden = false; });
  addEventListener('appinstalled', () => { $('installBtn').hidden = true; installEv = null; });
  $('installBtn').onclick = async () => { if (!installEv) return; installEv.prompt(); try { await installEv.userChoice; } catch (e) {} installEv = null; $('installBtn').hidden = true; };
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
  }
}
