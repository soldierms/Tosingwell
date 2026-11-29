// The "unsure" mark on an uncertain sol-fa bar must not break the first note (bug seen 2026-11-29 in a Claude
// reading of O Come, All Ye Faithful: "t{conf=0.75}, :d" — a low t turned into nonsense).
import { describe, expect, it } from 'vitest';
import { markFirstSolfaNote, readingToText } from '../shared/vision/toText';
import { parseSolfa } from '../shared/solfa/parse';
import type { ScoreReading } from '../shared/vision/schema';
import { barsOf } from './helpers';

const M = '{conf=0.75}';

describe('marking the first note of an uncertain sol-fa bar', () => {
  it('puts the mark after the octave marks', () => {
    expect(markFirstSolfaNote('t, :d ! r :m', M)).toBe(`t,${M} :d ! r :m`);
    expect(markFirstSolfaNote("d' :t ! l :s", M)).toBe(`d'${M} :t ! l :s`);
    expect(markFirstSolfaNote('s,, :- ! - :-', M)).toBe(`s,,${M} :- ! - :-`);
    expect(markFirstSolfaNote('d :- ! s, :d', M)).toBe(`d${M} :- ! s, :d`);
  });
  it('keeps a comma that divides two notes in one pulse as the divider', () => {
    expect(markFirstSolfaNote('s,,r :m', M)).toBe(`s,${M},r :m`);
    expect(markFirstSolfaNote('d,r :m', M)).toBe(`d${M},r :m`);
  });
  it('leaves bars that start with a rest or a hold alone', () => {
    expect(markFirstSolfaNote(':d ! r :m', M)).toBe(':d ! r :m');
    expect(markFirstSolfaNote('- :d ! r :m', M)).toBe('- :d ! r :m');
  });

  it('still reads text saved by older versions, with the mark before the octave mark', () => {
    const head = 'Key: G   Time: 4/4\n';
    const right = parseSolfa(`${head}A: | t, :d ! r :m | s, :m, ! t,, :d, |\n`);
    const old = parseSolfa(`${head}A: | t{conf=0.75}, :d ! r :m | s{conf=0.75}, :m, ! t,, :d, |\n`);
    expect(barsOf(old, 'A')).toEqual(barsOf(right, 'A'));
    expect(old.flags.filter((f) => f.level === 'error')).toEqual([]);
    // A mark followed by a comma and another note: the comma is still the pulse divider.
    const divider = parseSolfa(`${head}S: | d{conf=0.9},r :m ! f :s | d :- ! - :- |\n`);
    expect(barsOf(divider, 'S')).toEqual(barsOf(parseSolfa(`${head}S: | d,r :m ! f :s | d :- ! - :- |\n`), 'S'));
  });

  it('gives the same notes with or without the mark (the real bar from the reading)', () => {
    const bar = (solfa: string, confidence: number) => ({
      number: 1, events: [], solfa, solfaLyrics: null, repeatStart: false, repeatEnd: false, endBarline: 'single' as const,
      directives: [], unreadable: false, problem: null, region: null, confidence,
    });
    const reading = (confidence: number): ScoreReading => ({
      notation: 'solfa', title: 'T', composer: null, key: 'G', time: '4/4', tempo: null,
      parts: [{ voice: 'A', clef: 'none', bars: [bar('t, :d ! r :m', confidence), bar('s,,r :m ! f :s', confidence)] }],
      questions: [], photoProblems: [],
    });
    const sure = parseSolfa(readingToText(reading(0.95)).text);
    const unsure = parseSolfa(readingToText(reading(0.75)).text);
    expect(barsOf(unsure, 'A')).toEqual(barsOf(sure, 'A'));
    expect(unsure.parts.find((p) => p.id === 'A')!.measures[0].events[0].confidence).toBe(0.75);
    expect(unsure.flags.filter((f) => f.level === 'error')).toEqual([]);
  });
});
