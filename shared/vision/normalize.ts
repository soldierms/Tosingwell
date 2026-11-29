// Checking a reader's answer before the app uses it.
//
// Claude can't be held to SCORE_READING_SCHEMA by the API's structured outputs any more ("The compiled grammar
// is too large" — the schema is nested four levels deep with many nullable/enum fields), so it gets the schema
// as instructions (READING_JSON_INSTRUCTIONS) and its answer is checked here instead. Gemini's answers go
// through here too, as a safety net.
//
// Rules: accept the JSON even with code fences or a sentence around it; fill in missing fields with safe
// defaults; a note or rest that can't be understood is NEVER guessed — its whole bar becomes an empty bar
// marked unreadable (confidence 0), which the checks then show in red.

import {
  SCORE_READING_SCHEMA,
  type ReadingBar,
  type ReadingEvent,
  type ReadingPart,
  type ReadingPitch,
  type ScoreReading,
} from './schema';

/** Added to the system prompt for readers that are not held to the schema by the API (Claude). */
export const READING_JSON_INSTRUCTIONS = `

Reply with ONE JSON object and nothing else — no explanation, no markdown, no code fences. It must match this JSON Schema exactly (every property present; use null, false, 0 or [] where nothing applies):
${JSON.stringify(SCORE_READING_SCHEMA)}`;

export class ReadingFormatError extends Error {}

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const ACCIDENTALS = ['sharp', 'flat', 'natural', 'double-sharp', 'double-flat'] as const;
const LENGTHS = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'] as const;
const ARTICULATIONS = ['staccato', 'accent', 'tenuto', 'marcato'] as const;
const DYNAMICS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sf', 'sfz', 'fp'] as const;
const HAIRPINS = ['cresc-start', 'dim-start', 'end'] as const;
const VOICES = ['S', 'A', 'T', 'B'] as const;
const CLEFS = ['treble', 'bass', 'treble8vb', 'none'] as const;
const BARLINES = ['single', 'double', 'final'] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const bool = (v: unknown) => v === true;
const int = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback);
const conf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);

/** The JSON object in a reply, even with code fences or words around it. */
function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
  }
  throw new ReadingFormatError('The reading came back incomplete or garbled. Please try again.');
}

/** A note/rest as the app needs it, or undefined if it can't be understood (never guessed). */
function event(v: unknown): ReadingEvent | undefined {
  if (!isObj(v)) return undefined;
  const kind = oneOf(['note', 'rest'] as const, v.kind);
  const length = oneOf(LENGTHS, v.length);
  if (!kind || !length) return undefined;
  const pitches: ReadingPitch[] = [];
  if (kind === 'note') {
    if (!Array.isArray(v.pitches) || !v.pitches.length) return undefined;
    for (const p of v.pitches) {
      if (!isObj(p)) return undefined;
      const step = oneOf(STEPS, p.step);
      if (!step || typeof p.octave !== 'number' || !Number.isFinite(p.octave)) return undefined;
      pitches.push({ step, octave: Math.round(p.octave), accidental: oneOf(ACCIDENTALS, p.accidental) ?? null });
    }
  }
  const tup = isObj(v.tupletStart) ? v.tupletStart : null;
  return {
    kind,
    pitches,
    length,
    dots: Math.min(2, Math.max(0, int(v.dots, 0))),
    tie: kind === 'note' && bool(v.tie),
    grace: bool(v.grace),
    tupletStart: tup ? { actual: int(tup.actual, 3), normal: int(tup.normal, 2) } : null,
    tupletEnd: bool(v.tupletEnd),
    articulations: Array.isArray(v.articulations) ? v.articulations.map((a) => oneOf(ARTICULATIONS, a)).filter((a) => a !== undefined) : [],
    fermata: bool(v.fermata),
    dynamic: oneOf(DYNAMICS, v.dynamic) ?? null,
    hairpin: oneOf(HAIRPINS, v.hairpin) ?? null,
    slur: oneOf(['start', 'end'] as const, v.slur) ?? null,
    lyric: str(v.lyric),
    confidence: conf(v.confidence),
  };
}

function bar(v: unknown, index: number): ReadingBar {
  const b = isObj(v) ? v : {};
  const rawEvents = Array.isArray(b.events) ? b.events : [];
  const events = rawEvents.map(event);
  const broken = events.some((e) => e === undefined);
  const r = isObj(b.region) ? b.region : null;
  const region =
    r && [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n))
      ? { x: r.x as number, y: r.y as number, w: r.w as number, h: r.h as number }
      : null;
  const problem = str(b.problem);
  return {
    number: int(b.number, index + 1),
    // A bar with a note the app can't understand is emptied and flagged — never half-guessed.
    events: broken ? [] : (events as ReadingEvent[]),
    solfa: str(b.solfa),
    solfaLyrics: str(b.solfaLyrics),
    repeatStart: bool(b.repeatStart),
    repeatEnd: bool(b.repeatEnd),
    endBarline: oneOf(BARLINES, b.endBarline) ?? 'single',
    directives: strings(b.directives),
    unreadable: broken || bool(b.unreadable) || !isObj(v),
    problem: broken ? [problem, 'The reader gave a note the app could not understand; fill this bar in from the page.'].filter(Boolean).join(' ') : problem,
    region,
    confidence: broken || !isObj(v) ? 0 : conf(b.confidence),
  };
}

function part(v: unknown): ReadingPart | undefined {
  if (!isObj(v)) return undefined;
  const voice = oneOf(VOICES, v.voice);
  if (!voice) return undefined;
  return { voice, clef: oneOf(CLEFS, v.clef) ?? 'none', bars: (Array.isArray(v.bars) ? v.bars : []).map(bar) };
}

/** Turns a reader's reply (text) into a checked ScoreReading. Throws ReadingFormatError if it isn't one. */
export function readingFromText(text: string): ScoreReading {
  const raw = extractJson(text);
  if (!isObj(raw)) throw new ReadingFormatError('The reading came back in the wrong shape. Please try again.');
  const notation = oneOf(['staff', 'solfa', 'not-music'] as const, raw.notation);
  if (!notation || !Array.isArray(raw.parts)) throw new ReadingFormatError('The reading came back in the wrong shape. Please try again.');
  const parts = raw.parts.map(part).filter((p): p is ReadingPart => p !== undefined);
  return {
    notation,
    title: str(raw.title),
    composer: str(raw.composer),
    key: str(raw.key),
    time: str(raw.time),
    tempo: str(raw.tempo),
    parts,
    questions: strings(raw.questions),
    photoProblems: strings(raw.photoProblems),
  };
}
