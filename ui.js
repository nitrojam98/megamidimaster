// ui.js – the top bar, its two drop-down panels, views, paper colour, full screen and app installation.
import { $, S, store, on, seg, setSeg, setMsg } from './core.js';
import { audio, preloadRange, updateSoundInfo } from './audio.js';
import { restart, togglePlay, setTempo, setMode, setHand } from './practice.js';
import { applyZoom } from './score.js';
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
  const showTempo = () => { $('tempoVal').textContent = Math.round(S.tempo * 100) + ' %'; practLabel(); };
  tempoInput.value = Math.round(S.tempo * 100);
  tempoInput.oninput = () => { setTempo(+tempoInput.value); showTempo(); };
  const step = d => { tempoInput.value = Math.max(25, Math.min(150, +tempoInput.value + d)); tempoInput.oninput(); };
  $('tDown').onclick = () => step(-5); $('tUp').onclick = () => step(5);
  showTempo();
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
