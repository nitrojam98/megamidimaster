// library.js – your pieces, stored in this browser (IndexedDB): folders, adding files and ZIPs,
// Android "Teilen" inbox, favourites, best scores, backup and restore.
// Record: { id, title, file, kind: 'xml'|'mxl'|'midi'|'demo'|'inbox', data: Blob, folder, added, played, best, fav, fing }
import { $, S, store, esc, on, setMsg, armed, APP_VERSION } from './core.js';
import { sniff } from './zip.js';
import { loadData, osmd } from './score.js';
import { autoFinger, drawFingerOverlay, hasFingerings } from './fingering.js';
import { FING_ALGO } from './fingeralgo.js';

// ---------- storage ----------
export const DB = {
  db: null, mem: null,
  async open() {
    if (this.db || this.mem) return;
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('megamidimaster', 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('songs')) r.result.createObjectStore('songs', { keyPath: 'id' }); };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    } catch (e) { this.mem = new Map(); }       // private mode etc.: keep it in memory for this visit
  },
  async run(mode, fn) {
    await this.open();
    return new Promise((res, rej) => {
      const t = this.db.transaction('songs', mode), req = fn(t.objectStore('songs'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  async all() { await this.open(); return this.mem ? [...this.mem.values()] : (await this.run('readonly', st => st.getAll())) || []; },
  async get(id) { await this.open(); return this.mem ? this.mem.get(id) : this.run('readonly', st => st.get(id)); },
  async put(x) { await this.open(); if (this.mem) this.mem.set(x.id, x); else await this.run('readwrite', st => st.put(x)); },
  async del(id) { await this.open(); if (this.mem) this.mem.delete(id); else await this.run('readwrite', st => st.delete(id)); }
};
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pieces = async () => (await DB.all()).filter(r => r.kind !== 'inbox');
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const KIND_LABEL = { xml: 'MusicXML', mxl: 'MusicXML', midi: 'MIDI – nur fallende Noten', demo: 'Beispiel' };
const ago = t => { if (!t) return 'noch nie geübt'; const d = Math.floor((Date.now() - t) / 86400000); return d <= 0 ? 'heute geübt' : d === 1 ? 'gestern geübt' : 'vor ' + d + ' Tagen geübt'; };

// ---------- folders ----------
// '*' = all pieces, '-' = pieces without folder, anything else = folder name
let view = store.get('libFolder', '*');
const emptyFolders = () => store.get('folders', []);
const folderList = list => [...new Set([...emptyFolders(), ...list.map(r => r.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'de'));
const cleanName = s => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 60);
function rememberFolder(name) { if (name && !emptyFolders().includes(name)) store.set('folders', [...emptyFolders(), name]); }
async function renameFolder(from, to) {
  for (const r of await DB.all()) if (r.folder === from) { r.folder = to; await DB.put(r); }
  store.set('folders', [...new Set(emptyFolders().map(f => f === from ? to : f))]);
  if (view === from) setViewFolder(to);
}
async function deleteFolder(name) {      // the pieces stay, they just leave the folder
  for (const r of await DB.all()) if (r.folder === name) { r.folder = ''; await DB.put(r); }
  store.set('folders', emptyFolders().filter(f => f !== name));
  setViewFolder('*');
}
function setViewFolder(v) { view = v; store.set('libFolder', v); }

/** Small built-in dialog asking for a name (prompt() is not available everywhere). */
function askName(title, value = '') {
  return new Promise(res => {
    const d = $('nameDlg'); $('nameTitle').textContent = title; $('nameInput').value = value;
    const done = v => { d.close(); $('nameOk').onclick = $('nameCancel').onclick = null; $('nameForm').onsubmit = null; res(v); };
    $('nameForm').onsubmit = e => { e.preventDefault(); done(cleanName($('nameInput').value) || null); };
    $('nameCancel').onclick = () => done(null);
    d.showModal(); setTimeout(() => $('nameInput').focus(), 50);
  });
}

// ---------- adding ----------
/** Adds files (ZIPs are unpacked; a ZIP becomes a folder of its own unless one is chosen). */
export async function addFiles(files, folder = '', depth = 0) {
  const added = [], problems = [];
  for (const f of files) {
    let r;
    try { r = await sniff(f); } catch (e) { r = { err: 'konnte nicht gelesen werden.' }; }
    if (r.multi) {
      if (depth > 2) continue;
      const sub = await addFiles(r.multi, folder || (depth === 0 ? cleanName(f.name.replace(/\.zip$/i, '')) : ''), depth + 1);
      added.push(...sub.added); problems.push(...sub.problems.map(x => '(aus „' + f.name + '“) ' + x));
      if (!r.multi.length) problems.push('„' + f.name + '“ ließ sich nicht entpacken.');
      continue;
    }
    if (r.err) { problems.push('„' + f.name + '“ ' + r.err); continue; }
    let title = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    if (r.kind === 'xml' || (r.kind === 'mxl' && r.text)) {   // title from the score itself
      const m = (r.text || await r.data.text()).match(/<(work-title|movement-title)>([^<]+)</);
      if (m && m[2].trim()) title = m[2].trim().replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    }
    // copy the bytes: on Android a picked file can become unreadable later if only a reference is kept
    const data = new Blob([await r.data.arrayBuffer()], { type: r.data.type || 'application/octet-stream' });
    const rec = { id: newId(), title, file: f.name, kind: r.kind, data, folder, added: Date.now(), played: 0, best: null, fav: false };
    try { await DB.put(rec); added.push(rec); rememberFolder(folder); }
    catch (e) { problems.push('„' + f.name + '“ konnte nicht gespeichert werden (' + (e && e.message || e) + ').'); }
  }
  return { added, problems };
}
const addReport = (added, problems, how = '') =>
  (added.length ? plural(added.length, 'Stück', 'Stücke') + how + ' hinzugefügt. ' : '') + (problems.length ? 'Nicht hinzugefügt: ' + problems.join(' ') : '');

// ---------- opening ----------
export let curRec = null;
export async function openSong(rec) {
  curRec = rec; store.set('lastId', rec.id); S.fing = Object.assign({}, rec.fing || {}); S.loopPref = rec.loop || null;
  try { await loadData(rec.kind, rec.data, rec.title); }
  catch (err) { console.error(err); setMsg('„' + rec.title + '“ konnte nicht gelesen werden: ' + (err && err.message || err), 'bad'); return; }
  if (S.kind === 'xml' && osmd && osmd.Sheet && rec.kind !== 'demo') {
    const t = (osmd.Sheet.TitleString || '').trim(); if (t && t !== rec.title) { rec.title = t; $('title').textContent = t; }
  }
  // new piece → suggest; older suggestions (made by an earlier version of the algorithm) are redone, your own stay
  const oldSug = rec.fing && rec.fingAlgo !== FING_ALGO && Object.values(rec.fing).some(e => e.s === 'a');
  if (S.steps.length && ((!rec.fing && store.get('autoNew', true)) || oldSug)) { autoFinger(); drawFingerOverlay(); }
  rec.fingAlgo = FING_ALGO;
  rec.fing = hasFingerings() ? S.fing : rec.fing;
  rec.played = Date.now(); DB.put(rec).catch(() => {});
}

// ---------- the library dialog ----------
export async function renderLib(info) {
  const q = $('libSearch').value.trim().toLowerCase(), all = await pieces(), folders = folderList(all);
  if (view !== '*' && view !== '-' && !folders.includes(view)) setViewFolder('*');
  const count = f => all.filter(r => f === '*' || (f === '-' ? !r.folder : r.folder === f)).length;
  const chip = (v, label) => `<button class="fchip" data-folder="${esc(v)}" aria-pressed="${view === v}">${esc(label)} <span>${count(v)}</span></button>`;
  $('folderBar').innerHTML = chip('*', 'Alle') + folders.map(f => chip(f, '📁 ' + f)).join('') +
    (folders.length && count('-') ? chip('-', 'Ohne Ordner') : '') +
    `<button class="fchip add" data-fact="new">+ Ordner</button>` +
    (view !== '*' && view !== '-' ? `<span class="factions"><button class="fchip" data-fact="rename">Umbenennen</button><button class="fchip del" data-fact="delete">Ordner löschen</button></span>` : '');
  let list = q ? all.filter(r => (r.title || '').toLowerCase().includes(q) || (r.file || '').toLowerCase().includes(q) || (r.folder || '').toLowerCase().includes(q))
    : all.filter(r => view === '*' || (view === '-' ? !r.folder : r.folder === view));
  list.sort((a, b) => (b.fav - a.fav) || ((b.played || 0) - (a.played || 0)) || (b.added - a.added));
  const showFolder = q || view === '*';
  $('libGrid').innerHTML = list.length ? list.map(r => `<div class="tile${curRec && curRec.id === r.id ? ' cur' : ''}" data-id="${esc(r.id)}">
    <button class="open" data-act="open"><b>${esc(r.title)}</b><span class="tag">${esc(KIND_LABEL[r.kind] || r.kind)}</span>${showFolder && r.folder ? `<small>📁 ${esc(r.folder)}</small>` : ''}<small>${esc(ago(r.played))}</small>${r.best != null ? `<span class="best">Bestwert ${esc(r.best)} %</span>` : ''}</button>
    <button class="fav" data-act="fav" aria-pressed="${!!r.fav}" aria-label="Favorit">★</button>
    <div class="tacts"><button class="del" data-act="move">📁 Ordner</button>${r.kind === 'demo' ? '' : '<button class="del" data-act="del">Entfernen</button>'}</div></div>`).join('')
    : `<div class="empty">${all.length ? (q ? 'Nichts gefunden.' : 'Dieser Ordner ist leer. Tippe auf „+ Stücke hinzufügen“ – neue Stücke landen dann direkt hier.') : 'Noch keine Stücke. Tippe auf „+ Stücke hinzufügen“ und wähle MusicXML-, MIDI- oder ZIP-Dateien aus.'}</div>`;
  $('libInfo').textContent = info || ('Version ' + APP_VERSION + ' · ' + plural(all.length, 'Stück', 'Stücke') +
    (DB.mem ? ' – Achtung: Speichern ist hier nicht möglich, die Liste geht beim Schließen verloren.' : ' – gespeichert in diesem Browser.'));
}
export async function openLibrary(info) { await renderLib(info); if (!$('libDlg').open) $('libDlg').showModal(); }

async function moveToFolder(rec) {
  const folders = folderList(await pieces());
  $('moveTitle').textContent = '„' + rec.title + '“ verschieben nach …';
  $('moveList').innerHTML = [['', 'Ohne Ordner'], ...folders.map(f => [f, '📁 ' + f])]
    .map(([v, l]) => `<button class="btn" data-folder="${esc(v)}" aria-pressed="${(rec.folder || '') === v}">${esc(l)}</button>`).join('') +
    '<button class="btn" data-new="1">+ Neuer Ordner …</button>';
  const d = $('moveDlg');
  $('moveList').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    let target = b.dataset.folder;
    if (b.dataset.new) { d.close(); target = await askName('Neuer Ordner'); if (target == null) return; rememberFolder(target); }
    rec.folder = target || ''; await DB.put(rec); if (d.open) d.close(); renderLib();
  };
  $('moveCancel').onclick = () => d.close();
  d.showModal();
}

// ---------- backup ----------
const toB64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
const fromB64 = (b64, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: type || 'application/octet-stream' }); };
async function exportBackup() {
  const list = await pieces(), out = [];
  for (const r of list) out.push({ ...r, data: r.data instanceof Blob ? await toB64(r.data) : null, type: r.data instanceof Blob ? r.data.type : '' });
  const blob = new Blob([JSON.stringify({ app: 'megamidimaster', v: 2, saved: new Date().toISOString(), folders: emptyFolders(), songs: out })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'megamidimaster-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('libInfo').textContent = 'Backup mit ' + plural(list.length, 'Stück', 'Stücken') + ' gespeichert (Ordner „Downloads“).';
}
async function importBackup(f) {
  try {
    const j = JSON.parse(await f.text()); if (!j || !Array.isArray(j.songs)) throw new Error('Keine Backup-Datei');
    (j.folders || []).forEach(rememberFolder);
    const have = new Set((await DB.all()).map(r => r.id)); let n = 0;
    for (const r of j.songs) { if (!r || !r.id || have.has(r.id)) continue; await DB.put({ ...r, folder: r.folder || '', data: r.data ? fromB64(r.data, r.type) : null }); n++; }
    await renderLib(plural(n, 'Stück', 'Stücke') + ' aus dem Backup übernommen.');
  } catch (err) { $('libInfo').textContent = 'Backup konnte nicht gelesen werden: ' + (err && err.message || err); }
}

// ---------- start-up ----------
/** Sorts files that arrived via Android "Teilen", makes sure the example exists and opens the last piece. */
export async function startLibrary() {
  const shared = new URLSearchParams(location.search).get('shared');
  if (shared !== null) { try { history.replaceState(null, '', location.pathname); } catch (e) {} }
  let list = [];
  try { list = await DB.all(); } catch (e) {}
  const inbox = list.filter(r => r.kind === 'inbox');
  let note = '';
  if (inbox.length) {
    const { added, problems } = await addFiles(inbox.map(r => new File([r.data], r.file || 'Datei')));
    for (const r of inbox) await DB.del(r.id).catch(() => {});
    list = list.filter(r => r.kind !== 'inbox').concat(added);
    note = addReport(added, problems, ' über „Teilen“');
  } else if (shared === '0') note = 'Die geteilte Datei war keine MusicXML-, MIDI- oder ZIP-Datei.';
  if (note) await openLibrary(note);
  if (!window.opensheetmusicdisplay) { setMsg('Die Notenanzeige konnte nicht geladen werden – bitte Internetverbindung prüfen.', 'bad'); return; }
  if (!list.some(r => r.kind === 'demo')) {
    const demo = { id: 'demo-ode', title: 'Ode an die Freude (Beispiel)', file: '', kind: 'demo', data: null, folder: '', added: 0, played: 0, best: null, fav: false };
    try { await DB.put(demo); } catch (e) {} list.push(demo);
  }
  const last = list.find(r => r.id === store.get('lastId', '')) || list.find(r => r.kind === 'demo') || list.find(r => r.kind !== 'inbox');
  if (last) await openSong(last);
  if (note) renderLib(note);
}

export function initLibrary() {
  $('libBtn').onclick = () => openLibrary();
  $('libClose').onclick = () => $('libDlg').close();
  $('libSearch').oninput = () => renderLib();
  $('addBtn').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
    $('libInfo').textContent = 'Prüfe ' + plural(files.length, 'Datei', 'Dateien') + ' …';
    const { added, problems } = await addFiles(files, view !== '*' && view !== '-' ? view : '');
    if (added.length === 1 && !problems.length) { $('libDlg').close(); openSong(added[0]); return; }
    await openLibrary(addReport(added, problems));
  };
  $('folderBar').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.folder != null) { setViewFolder(b.dataset.folder); $('libSearch').value = ''; return renderLib(); }
    if (b.dataset.fact === 'new') { const n = await askName('Neuer Ordner'); if (n) { rememberFolder(n); setViewFolder(n); } return renderLib(); }
    if (b.dataset.fact === 'rename') { const n = await askName('Ordner umbenennen', view); if (n && n !== view) await renameFolder(view, n); return renderLib(); }
    if (b.dataset.fact === 'delete') armed(b, 'Wirklich? Stücke bleiben erhalten', async () => { await deleteFolder(view); renderLib(); });
  };
  $('libGrid').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('.tile').dataset.id, rec = await DB.get(id); if (!rec) return;
    if (b.dataset.act === 'open') { $('libDlg').close(); openSong(rec); }
    else if (b.dataset.act === 'fav') { rec.fav = !rec.fav; await DB.put(rec); renderLib(); }
    else if (b.dataset.act === 'move') moveToFolder(rec);
    else if (b.dataset.act === 'del') armed(b, 'Wirklich entfernen?', async () => { await DB.del(id); renderLib(); });
  };
  $('expBtn').onclick = exportBackup;
  $('impBtn').onclick = () => $('bfile').click();
  $('bfile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); };
  on('reload', () => { if (curRec) openSong(curRec); });
  on('fing-changed', () => { if (curRec) { curRec.fing = S.fing; DB.put(curRec).catch(() => {}); } });
  on('loop-changed', () => { if (curRec && S.steps.length) { curRec.loop = { on: S.loop.on, from: S.loop.from, to: S.loop.to }; DB.put(curRec).catch(() => {}); } });
  on('finished', async acc => {
    if (!curRec || S.mode === 'listen') return;
    curRec.played = Date.now(); if (curRec.best == null || acc > curRec.best) curRec.best = acc;
    try { await DB.put(curRec); } catch (e) {}
  });
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
}
