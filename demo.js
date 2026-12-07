// demo.js – the built-in example: Ode an die Freude (Beethoven, public domain), own simple arrangement.
export function demoXml() {
  const P = s => { const [, st, oc] = s.match(/^([A-G])(\d)$/); return `<pitch><step>${st}</step><octave>${oc}</octave></pitch>`; };
  const TY = { 1: 'eighth', 2: 'quarter', 3: 'quarter', 4: 'half', 8: 'whole' };
  const N = (p, d, staff, voice, chord) => `<note>${chord ? '<chord/>' : ''}${P(p)}<duration>${d}</duration><voice>${voice}</voice><type>${TY[d]}</type>${d === 3 ? '<dot/>' : ''}<staff>${staff}</staff></note>`;
  const rh = [['E4 2 E4 2 F4 2 G4 2'], ['G4 2 F4 2 E4 2 D4 2'], ['C4 2 C4 2 D4 2 E4 2'], ['E4 3 D4 1 D4 4'], ['E4 2 E4 2 F4 2 G4 2'], ['G4 2 F4 2 E4 2 D4 2'], ['C4 2 C4 2 D4 2 E4 2'], ['D4 3 C4 1 C4 4']];
  const lh = ['C3 8', 'G2 4 B2 4', 'A2 4 F2 4', 'G2 8', 'C3 8', 'G2 4 B2 4', 'A2 4 F2 4', 'G2 4 C3 4'];
  const seq = s => { const a = s.split(' '), r = []; for (let i = 0; i < a.length; i += 2) r.push([a[i], +a[i + 1]]); return r; };
  let body = '';
  rh.forEach((r, i) => {
    body += `<measure number="${i + 1}">`;
    if (i === 0) body += `<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>100</per-minute></metronome></direction-type><sound tempo="100"/></direction>`;
    seq(r[0]).forEach(([p, d]) => body += N(p, d, 1, 1));
    body += '<backup><duration>8</duration></backup>';
    seq(lh[i]).forEach(([p, d]) => body += N(p, d, 2, 2));
    if (i === 7) body += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    body += '</measure>';
  });
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><work><work-title>Ode an die Freude (Beispiel)</work-title></work><identification><creator type="composer">L. v. Beethoven</creator></identification><part-list><score-part id="P1"><part-name>Klavier</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`;
}
