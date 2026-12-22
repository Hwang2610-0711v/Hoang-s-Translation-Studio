import type { GlossaryEntry } from '../types/manga';
import { createId } from './geometry';

export interface IncomingGlossaryUpdate {
  source_term?: string;
  target_term?: string;
  pronoun_rule?: string;
  note?: string;
}

/**
 * Merge newly discovered glossary entries into existing chapter glossary.
 * - Case-insensitive + trimmed deduplication on sourceTerm
 * - Preserves user-locked entries untouched
 * - Fills empty fields of unlocked entries when richer info arrives
 */
export function mergeGlossaryUpdates(
  existing: GlossaryEntry[],
  incoming: IncomingGlossaryUpdate[]
): GlossaryEntry[] {
  const result = existing.map((e) => ({ ...e }));
  const indexByKey = new Map<string, number>();

  result.forEach((entry, idx) => {
    const key = entry.sourceTerm.trim().toLowerCase();
    if (key) indexByKey.set(key, idx);
  });

  for (const raw of incoming) {
    const sourceTerm = (raw.source_term ?? '').trim();
    const targetTerm = (raw.target_term ?? '').trim();
    const pronounRule = (raw.pronoun_rule ?? '').trim();
    const note = (raw.note ?? '').trim();

    if (!sourceTerm || (!targetTerm && !pronounRule)) continue;
    const key = sourceTerm.toLowerCase();
    const foundIdx = indexByKey.get(key);

    if (foundIdx === undefined) {
      indexByKey.set(key, result.length);
      result.push({
        id: createId('gl'),
        sourceTerm,
        targetTerm,
        pronounRule,
        note,
        locked: false,
      });
      continue;
    }

    const current = result[foundIdx];
    if (current.locked) continue;

    result[foundIdx] = {
      ...current,
      targetTerm: current.targetTerm || targetTerm,
      pronounRule: current.pronounRule || pronounRule,
      note: current.note || note,
    };
  }

  return result;
}

export function formatGlossaryForPrompt(glossary: GlossaryEntry[]): string {
  if (!glossary.length) return 'Chưa có từ điển cố định. Hãy tự trích xuất tên nhân vật & quy tắc xưng hô quan trọng.';
  return glossary
    .map((g, idx) => {
      const parts = [`${idx + 1}. "${g.sourceTerm}" → "${g.targetTerm || g.sourceTerm}"`];
      if (g.pronounRule) parts.push(`xưng hô: ${g.pronounRule}`);
      if (g.note) parts.push(`ghi chú: ${g.note}`);
      return parts.join(' | ');
    })
    .join('\n');
}
