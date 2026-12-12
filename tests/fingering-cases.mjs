// Test material for fingeralgo.js. // Canonical textbook fingerings (scales, arpeggios, five-finger patterns, chords) as test material.
const N = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = s => { const m = /^([A-G])([#b]?)(\d)$/.exec(s); return 12 * (+m[3] + 1) + N[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
function scale(tonic, oct, steps) { // returns 15 midi notes of a 2-octave major scale
  const iv = [2, 2, 1, 2, 2, 2, 1]; let m = midi(tonic + oct); const out = [m];
  for (let i = 0; i < 14; i++) { m += iv[i % 7]; out.push(m); } return out;
}
const RH = { C: '123123412312345', G: '123123412312345', D: '123123412312345', A: '123123412312345', E: '123123412312345', B: '123123412312345',
  F: '123412312341234', Bb: '412312341231234', Eb: '312341231234123', Ab: '341231234123123', Db: '231234123123412', 'F#': '234123123412312' };
const LH = { C: '543213214321321', G: '543213214321321', D: '543213214321321', A: '543213214321321', E: '543213214321321', F: '543213214321321',
  B: '432143213214321', Bb: '321432132143213', Eb: '321432132143213', Ab: '321432132143213', Db: '321432132143213', 'F#': '432132143213214' };
export const tests = [];
const seq = (name, h, notes, fingers, dt = 0.25) => {   // notes: array of midi or arrays (chords)
  const steps = notes.map((x, i) => ({ t: i * dt, notes: [].concat(x).map(m => ({ m, h, d: dt })) }));
  const want = {}; let j = 0;
  notes.forEach((x, i) => [].concat(x).forEach(m => { want[i + ':' + m] = +fingers[j++]; }));
  tests.push({ name, steps, want });
};
for (const k of Object.keys(RH)) { const s = scale(k.length > 1 ? k : k, 4, 0); const up = s, f = RH[k].split('');
  seq('Tonleiter ' + k + ' rechts', 'R', up.concat(up.slice(0, -1).reverse()), f.concat(f.slice(0, -1).reverse())); }
for (const k of Object.keys(LH)) { const s = scale(k, 2, 0), f = LH[k].split('');
  seq('Tonleiter ' + k + ' links', 'L', s.concat(s.slice(0, -1).reverse()), f.concat(f.slice(0, -1).reverse())); }
// harmonic minor scales (same fingering as the major scale on the same white key)
const minor = (t, o) => { const iv = [2, 1, 2, 2, 1, 3, 1]; let m = midi(t + o); const r = [m]; for (let i = 0; i < 14; i++) { m += iv[i % 7]; r.push(m); } return r; };
for (const k of ['A', 'E', 'D']) { const s = minor(k, 4), f = '123123412312345'.split(''); seq('Moll ' + k + ' rechts', 'R', s.concat(s.slice(0, -1).reverse()), f.concat(f.slice(0, -1).reverse()));
  const l = minor(k, 2), g = '543213214321321'.split(''); seq('Moll ' + k + ' links', 'L', l.concat(l.slice(0, -1).reverse()), g.concat(g.slice(0, -1).reverse())); }
// chromatic scale, right hand
{ const s = []; for (let i = 0; i <= 12; i++) s.push(60 + i); const f = '1313123131312'.split(''); seq('Chromatisch rechts', 'R', s.concat(s.slice(0, -1).reverse()), f.concat(f.slice(0, -1).reverse()), 0.15); }
// arpeggios
const arp = (r, o) => { const b = midi(r + o), th = [0, 4, 7, 12, 16, 19, 24]; return th.map(x => b + x); };
for (const k of ['C', 'G', 'F']) {
  const a = arp(k, 4); seq('Arpeggio ' + k + ' rechts', 'R', a.concat(a.slice(0, -1).reverse()), '1231235'.split('').concat('123123'.split('').reverse()));
  const b = arp(k, 2); seq('Arpeggio ' + k + ' links', 'L', b.concat(b.slice(0, -1).reverse()), '5421421'.split('').concat('542142'.split('').reverse()));
}
// Hanon no. 1 (first four groups)
{ const pat = [0, 4, 5, 7, 9, 7, 5, 4], deg = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21];
  const white = i => midi('C4') + (Math.floor(i / 7) * 12) + [0, 2, 4, 5, 7, 9, 11][i % 7];
  const notesR = [], notesL = []; for (let g = 0; g < 4; g++) for (const p of [0, 2, 3, 4, 5, 4, 3, 2]) { notesR.push(white(g + p)); notesL.push(white(g + p) - 24); }
  seq('Hanon 1 rechts', 'R', notesR, '12345432'.repeat(4), 0.15);
  seq('Hanon 1 links', 'L', notesL, '54321234'.repeat(4), 0.15); }
// Ode an die Freude
seq('Ode an die Freude', 'R', ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4', 'E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'D4', 'C4', 'C4'].map(midi),
  '334554321123322334554321123211', 0.4);
// Alberti bass
seq('Alberti-Bass', 'L', ['C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'G3', 'B2', 'G3', 'D3', 'G3', 'C3', 'G3', 'E3', 'G3'].map(midi), '5131513151315131', 0.15);
// block chords
seq('Akkorde rechts', 'R', [['C4', 'E4', 'G4'], ['C4', 'F4', 'A4'], ['B3', 'D4', 'G4'], ['C4', 'E4', 'G4']].map(c => c.map(midi)), '135135125135', 0.8);
seq('Akkorde links', 'L', [['C3', 'E3', 'G3'], ['C3', 'F3', 'A3'], ['B2', 'D3', 'G3'], ['C3', 'E3', 'G3']].map(c => c.map(midi)), '531521531531', 0.8);
