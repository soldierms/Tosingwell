// The "this reading looks unreliable" warning after a photo reading.
import { describe, expect, it } from 'vitest';
import { fromReading, unreliableReading } from '../shared/analysis/reliability';
import { analyzeScore } from '../shared/analysis/checks';
import { parseStaffText } from '../shared/staff/parse';
import { fixture } from './helpers';

const warn = (text: string) => {
  const score = parseStaffText(text);
  return unreliableReading(score, [...score.flags, ...analyzeScore(score)]);
};

// A real free-Gemini reading of the first half of Ka Kyerɛ Yesu (2026-11-29): eighths read as quarters, most
// pitches wrong, every note "95% sure". (First line of each part; {conf} marks left out.)
const BAD_READING = `Title: KA KYERƐ YESU
Key: G
Time: 4/4
S: | G4q. A4s B4s C5e B4e re D5e | C5q B4q A4q G4h | D5s D5s D5s E5s D5e Cn5e re D5e | C5q C#5q D5q G4h |
A: | D4q. E4s F4s G4e G4e re G4e | G4q G4q F4q D4h | B4s B4s B4s C5s B4e A4e re G4e | G4q A4q F4q D4h |
T: | D3q. C3s D3s E3e D3e re G3e | E3q D3q C3q B2h | G3s G3s G3s G3s G3e F3e re G3e | E3q G3q F3q D3h |
B: | G2q. A2s B2s C3e G2e re G2e | C3q G2q D3q G2h | G2s G2s G2s C3s G2e D3e re G2e | C3q A2q D3q G2h |
`;

describe('unreliable photo readings', () => {
  it('warns about the bad Gemini reading of Ka Kyerɛ Yesu', () => {
    const f = warn(BAD_READING);
    expect(f?.level).toBe('error');
    expect(f?.code).toBe('unreliable-reading');
    expect(f?.message).toMatch(/12 of 16 bars \(75%\) have the wrong number of beats/);
    expect(f?.message).toMatch(/Audiveris|Claude/);
  });

  it('knows a restored reading came from a photo by its {conf=…} marks', () => {
    const restored = BAD_READING.replace(/(\| |\s)([A-G][#bn]?\d[whqest]\.?|re)(?= |\s)/g, '$1$2{conf=0.95}');
    expect(restored).toContain('G4q.{conf=0.95}');
    expect(fromReading(parseStaffText(restored))).toBe(true);
    expect(fromReading(parseStaffText(fixture('evening-song.staff.txt')))).toBe(false);
    expect(fromReading(parseStaffText(fixture('old-hundredth.staff.txt')))).toBe(false);
  });

  it('stays quiet for correct songs', () => {
    for (const name of ['old-hundredth.staff.txt', 'evening-song.staff.txt']) expect(warn(fixture(name)), name).toBeUndefined();
  });

  it('stays quiet when only a bar or two is off (normal small reading slips)', () => {
    const lines = fixture('old-hundredth.staff.txt').split('\n');
    const i = lines.findIndex((l) => l.startsWith('S:'));
    lines[i] = lines[i].replace(/\| ([A-G][#bn]?\d)q /, '| $1h '); // one quarter misread as a half
    expect(warn(lines.join('\n'))).toBeUndefined();
  });
});
