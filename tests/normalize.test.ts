// Checking a reader's reply before the app uses it (shared/vision/normalize.ts).
import { describe, expect, it } from 'vitest';
import { READING_JSON_INSTRUCTIONS, ReadingFormatError, readingFromText } from '../shared/vision/normalize';
import { readingToText } from '../shared/vision/toText';
import { parseStaffText } from '../shared/staff/parse';

const note = (step: string, octave: number, length = 'quarter') => ({
  kind: 'note', pitches: [{ step, octave, accidental: null }], length, dots: 0, tie: false, grace: false,
  tupletStart: null, tupletEnd: false, articulations: [], fermata: false, dynamic: null, hairpin: null, slur: null,
  lyric: null, confidence: 0.9,
});
const bar = (number: number, events: unknown[]) => ({
  number, events, solfa: null, solfaLyrics: null, repeatStart: false, repeatEnd: false, endBarline: 'single',
  directives: [], unreadable: false, problem: null, region: null, confidence: 0.9,
});
const reading = (bars: unknown[]) => ({
  notation: 'staff', title: 'Test', composer: null, key: 'C', time: '4/4', tempo: null,
  parts: [{ voice: 'S', clef: 'treble', bars }], questions: [], photoProblems: [],
});
const GOOD = reading([bar(1, [note('C', 4), note('D', 4), note('E', 4), note('F', 4)])]);

describe('checking a reader reply', () => {
  it('accepts plain JSON, JSON in code fences, and JSON with a sentence around it', () => {
    for (const text of [
      JSON.stringify(GOOD),
      '```json\n' + JSON.stringify(GOOD, null, 2) + '\n```',
      'Here is the transcription:\n' + JSON.stringify(GOOD) + '\nLet me know if you need anything else.',
    ]) {
      const r = readingFromText(text);
      expect(r.parts[0].bars[0].events.map((e) => e.pitches[0].step)).toEqual(['C', 'D', 'E', 'F']);
    }
  });

  it('fills in fields the reader left out', () => {
    const sparse = { notation: 'staff', parts: [{ voice: 'A', bars: [{ events: [{ kind: 'rest', length: 'whole' }] }] }] };
    const r = readingFromText(JSON.stringify(sparse));
    expect(r.title).toBeNull();
    expect(r.questions).toEqual([]);
    expect(r.parts[0].clef).toBe('none');
    const b = r.parts[0].bars[0];
    expect(b.number).toBe(1);
    expect(b.endBarline).toBe('single');
    expect(b.events[0]).toMatchObject({ kind: 'rest', length: 'whole', dots: 0, tie: false, articulations: [] });
  });

  it('never guesses a note it cannot understand: the whole bar becomes an empty, flagged bar', () => {
    const bad = reading([
      bar(1, [note('C', 4), note('H', 4)]), // "H" is not a note name
      bar(2, [note('C', 4), { ...note('D', 4), length: 'quaver' }]), // unknown length
      bar(3, [note('E', 4, 'whole')]),
    ]);
    const r = readingFromText(JSON.stringify(bad));
    for (const b of r.parts[0].bars.slice(0, 2)) {
      expect(b.events).toEqual([]);
      expect(b.unreadable).toBe(true);
      expect(b.confidence).toBe(0);
      expect(b.problem).toMatch(/could not understand/);
    }
    expect(r.parts[0].bars[2].events).toHaveLength(1);
    // …and the app turns that into text with the bad bars flagged, not invented.
    const text = readingToText(r).text;
    const score = parseStaffText(text);
    expect(score.parts[0].measures).toHaveLength(3);
  });

  it('drops parts with an unknown voice and keeps the rest', () => {
    const r = readingFromText(JSON.stringify({ ...GOOD, parts: [...GOOD.parts, { voice: 'X', clef: 'bass', bars: [] }] }));
    expect(r.parts.map((p) => p.voice)).toEqual(['S']);
  });

  it('says plainly when the reply is not a reading at all', () => {
    expect(() => readingFromText('Sorry, I cannot read this image.')).toThrow(ReadingFormatError);
    expect(() => readingFromText('{"notation": "staff", "parts": [')).toThrow(/incomplete or garbled/);
    expect(() => readingFromText('{"hello": 1}')).toThrow(/wrong shape/);
  });

  it('keeps sol-fa bars (text, no note events) as they are', () => {
    const solfa = {
      notation: 'solfa', title: null, composer: null, key: 'G', time: '4/4', tempo: null,
      parts: [{ voice: 'S', clef: 'none', bars: [{ ...bar(1, []), solfa: 'd :r :m :f' }] }], questions: [], photoProblems: [],
    };
    const b = readingFromText(JSON.stringify(solfa)).parts[0].bars[0];
    expect(b.solfa).toBe('d :r :m :f');
    expect(b.unreadable).toBe(false);
  });

  it('gives Claude the whole schema in its instructions', () => {
    expect(READING_JSON_INSTRUCTIONS).toContain('"notation"');
    expect(READING_JSON_INSTRUCTIONS).toContain('"tupletStart"');
    expect(READING_JSON_INSTRUCTIONS).toMatch(/ONE JSON object and nothing else/);
  });
});
