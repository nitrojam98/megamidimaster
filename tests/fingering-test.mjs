// Run: node tests/fingering-test.mjs [-v]
// Compares the automatic fingering with textbook fingerings (scales in all keys, arpeggios, Hanon, chords …).
import { tests } from './fingering-cases.mjs';
import { suggestFingering } from '../fingeralgo.js';
const verbose = process.argv.includes('-v');
let tot = 0, ok = 0;
for (const t of tests) {
  const r = suggestFingering(t.steps); let n = 0, c = 0; const got = [], want = [];
  for (const k in t.want) { n++; if (r[k] === t.want[k]) c++; got.push(r[k]); want.push(t.want[k]); }
  tot += n; ok += c;
  if (verbose || c < n) console.log((c === n ? 'OK   ' : 'ABW. ') + t.name.padEnd(24) + ` ${c}/${n}` + (c < n ? `\n      Lehrbuch ${want.join('')}\n      App      ${got.join('')}` : ''));
}
console.log(`Übereinstimmung mit Lehrbuch-Fingersätzen: ${ok}/${tot} = ${(100 * ok / tot).toFixed(1)} %`);
