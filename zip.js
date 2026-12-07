// zip.js – recognising MusicXML / MXL / MIDI / ZIP by content, and a minimal ZIP reader (stored + deflate).

const latin = u8 => { let t = ''; for (let i = 0; i < u8.length; i++) t += String.fromCharCode(u8[i]); return t; };

// Minimal ZIP reader (stored + deflate) using the browser's own decompression
export function zipEntries(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('kein ZIP-Verzeichnis');
  const n = dv.getUint16(e + 10, true), out = []; let p = dv.getUint32(e + 16, true);
  for (let k = 0; k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true),
      nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const raw = u8.subarray(p + 46, p + 46 + nlen);
    const name = flags & 0x800 ? new TextDecoder('utf-8').decode(raw) : latin(raw);
    p += 46 + nlen + xlen + clen;
    if (!name.endsWith('/')) out.push({ name, method, csize, off });
  }
  return out;
}
export async function zipGet(buf, en) {
  const dv = new DataView(buf), start = en.off + 30 + dv.getUint16(en.off + 26, true) + dv.getUint16(en.off + 28, true);
  const raw = new Uint8Array(buf, start, en.csize);
  if (en.method === 0) return raw.slice();
  if (en.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('Komprimierung nicht unterstützt');
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
// Recognise a file by its content, not its name (Android often hides or changes extensions).
/** → { kind: 'xml'|'mxl'|'midi', data[, text] } or { multi: [File] } (a ZIP of pieces) or { err: 'reason' } */
export async function sniff(f) {
  const head = new Uint8Array(await f.slice(0, 16384).arrayBuffer()), h = latin(head);
  if (h.startsWith('MThd') || (h.startsWith('RIFF') && h.slice(8, 12) === 'RMID')) return { kind: 'midi', data: f };
  if (h.startsWith('%PDF')) return { err: 'ist eine PDF. Noten als PDF oder Foto zuerst mit einer Scanner-App (z. B. PlayScore) in MusicXML umwandeln.' };
  if (/^\x89PNG|^\xFF\xD8\xFF/.test(h)) return { err: 'ist ein Bild. Zuerst mit einer Scanner-App (z. B. PlayScore) in MusicXML umwandeln.' };
  if (h.startsWith('PK')) {
    const buf = await f.arrayBuffer(); let entries;
    try { entries = zipEntries(buf); } catch (e) { return { err: 'ist ein beschädigtes ZIP-Archiv.' }; }
    const names = entries.map(e => e.name);
    if (names.includes('META-INF/container.xml')) {                                 // a compressed MusicXML (.mxl)
      let text = '';
      try {                                                                          // read the score inside, for its title
        const dec = new TextDecoder('utf-8'), cont = dec.decode(await zipGet(buf, entries.find(e => e.name === 'META-INF/container.xml')));
        const root = (cont.match(/full-path=["']([^"']+)["']/) || [])[1], en = entries.find(e => e.name === root);
        if (en) text = dec.decode(await zipGet(buf, en)).slice(0, 20000);
      } catch (e) {}
      return { kind: 'mxl', data: f, text };
    }
    const music = entries.filter(e => !/^__MACOSX\/|(^|\/)\./.test(e.name) && /\.(musicxml|xml|mxl|midi?|zip)$/i.test(e.name));
    if (!music.length) return { err: names.some(n => /\.mscx$/i.test(n)) ? 'ist eine MuseScore-Datei (.mscz). In MuseScore über „Datei → Exportieren → MusicXML“ speichern.' : 'ist ein ZIP-Archiv ohne Noten darin.' };
    const files = [];
    for (const e of music) { try { files.push(new File([await zipGet(buf, e)], e.name.split('/').pop())); } catch (err) {} }
    return { multi: files };
  }
  // text: UTF-8 or UTF-16 (Finale and Sibelius sometimes save UTF-16)
  let enc = 'utf-8';
  if (head[0] === 0xFF && head[1] === 0xFE) enc = 'utf-16le'; else if (head[0] === 0xFE && head[1] === 0xFF) enc = 'utf-16be';
  else if (head[0] === 0x3C && head[1] === 0x00) enc = 'utf-16le'; else if (head[0] === 0x00 && head[1] === 0x3C) enc = 'utf-16be';
  let text;
  try { text = new TextDecoder(enc).decode(await f.arrayBuffer()); } catch (e) { return { err: 'konnte nicht gelesen werden.' }; }
  text = text.replace(/^﻿/, '');
  if (/<score-timewise/.test(text.slice(0, 20000))) return { err: 'ist MusicXML im Format „timewise“, das die Notenanzeige nicht kann. In MuseScore öffnen und neu als MusicXML exportieren.' };
  if (!/<score-partwise/.test(text.slice(0, 50000))) return { err: /<\?xml|<html/i.test(text.slice(0, 200)) ? 'ist eine XML-Datei, aber keine MusicXML-Noten.' : 'wurde nicht als MusicXML oder MIDI erkannt.' };
  if (enc !== 'utf-8') text = text.replace(/(<\?xml[^>]*encoding=["'])utf-16(["'])/i, '$1UTF-8$2');
  return { kind: 'xml', data: enc === 'utf-8' ? f : new Blob([text], { type: 'application/xml' }), text };
}

/** The MusicXML text inside a compressed .mxl file. */
export async function mxlScoreText(blob) {
  const buf = await blob.arrayBuffer(), entries = zipEntries(buf), dec = new TextDecoder('utf-8');
  const c = entries.find(e => e.name === 'META-INF/container.xml');
  const root = c ? (dec.decode(await zipGet(buf, c)).match(/full-path=["']([^"']+)["']/) || [])[1] : null;
  const en = entries.find(e => e.name === root) || entries.find(e => /\.(musicxml|xml)$/i.test(e.name) && !e.name.startsWith('META-INF'));
  return en ? dec.decode(await zipGet(buf, en)) : '';
}
