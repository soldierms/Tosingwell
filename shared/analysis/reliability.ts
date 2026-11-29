// Is a photo reading trustworthy enough to play? A reader that misreads lengths (eighths as quarters…) leaves
// many bars with the wrong number of beats — and when that happens the pitches are usually wrong too, even
// where the reader claimed to be sure. One clear warning says so, instead of only a long list of bar errors.

import type { Flag, Score } from '../model/types';

/** Share of bars with the wrong number of beats from which a reading counts as unreliable. */
export const UNRELIABLE_SHARE = 0.25;

/** A warning for a photo reading where many bars have the wrong number of beats, else undefined. */
export function unreliableReading(score: Score, flags: Flag[]): Flag | undefined {
  const total = score.parts.reduce((n, p) => n + p.measures.length, 0);
  if (total < 4) return undefined;
  const bad = new Set(flags.filter((f) => f.code === 'bar-length' && f.level === 'error').map((f) => `${f.part}:${f.measure}`)).size;
  if (bad < 2 || bad / total < UNRELIABLE_SHARE) return undefined;
  const pct = Math.round((bad / total) * 100);
  return {
    level: 'error',
    code: 'unreliable-reading',
    message:
      `This reading looks unreliable: ${bad} of ${total} bars (${pct}%) have the wrong number of beats, so many notes are ` +
      'probably wrong too — even ones not marked orange. Do not play or share it yet. Check every bar against the page, ' +
      'or read it again with a more accurate reader: Audiveris on your Mac (free, printed staff music) or Claude (paid).',
  };
}
