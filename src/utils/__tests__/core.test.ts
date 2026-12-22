import { describe, expect, it } from 'vitest';
import { descaleBox2d } from '../geometry';
import { mergeGlossaryUpdates } from '../glossary';
import { naturalSortFiles } from '../naturalSort';
import { parseStyledParagraphs, wrapTextBalanced } from '../textLayout';
import type { GlossaryEntry } from '../../types/manga';

describe('descaleBox2d', () => {
  it('converts normalized [ymin, xmin, ymax, xmax] to pixel rect', () => {
    const rect = descaleBox2d([100, 200, 500, 800], 1000, 2000);
    expect(rect).toEqual({ x: 200, y: 200, w: 600, h: 800 });
  });

  it('swaps inverted coordinates and clamps to [0, 1000]', () => {
    const rect = descaleBox2d([600, 900, 100, -50], 1000, 1000);
    expect(rect).toEqual({ x: 0, y: 100, w: 900, h: 500 });
  });

  it('rejects malformed or tiny boxes', () => {
    expect(descaleBox2d([10, 10, 11], 1000, 1000)).toBeNull();
    expect(descaleBox2d([10, 10, 11, 11], 100, 100, 14)).toBeNull();
    expect(descaleBox2d(['bad', 0, 100, 100], 1000, 1000)).toBeNull();
  });
});

describe('parseStyledParagraphs & wrapTextBalanced', () => {
  it('parses bold, italic, and bold-italic markdown segments', () => {
    const paras = parseStyledParagraphs('Xin **chào** *bạn* ***thân***!');
    expect(paras).toHaveLength(1);
    expect(paras[0]).toEqual([
      { text: 'Xin', bold: false, italic: false },
      { text: 'chào', bold: true, italic: false },
      { text: 'bạn', bold: false, italic: true },
      { text: 'thân', bold: true, italic: true },
      { text: '!', bold: false, italic: false },
    ]);
  });

  it('wraps lines balanced without orphan tail', () => {
    const text = 'Chúng ta nhất định phải đi ngay bây giờ thôi';
    // Uniform char width = 10px
    const lines = wrapTextBalanced(text, 240, (s) => s.length * 10);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    // Ensure balanced distribution rather than greedy packing leaving 1 short word
    const lastLine = lines[lines.length - 1];
    expect(lastLine.split(' ').length).toBeGreaterThanOrEqual(2);
    expect(lines.join(' ')).toBe(text);
  });
});

describe('mergeGlossaryUpdates', () => {
  it('deduplicates case-insensitively and preserves locked entries', () => {
    const existing: GlossaryEntry[] = [
      {
        id: '1',
        sourceTerm: 'Senpai',
        targetTerm: 'Đàn anh',
        pronounRule: 'em / anh',
        note: 'khóa bởi người dùng',
        locked: true,
      },
      {
        id: '2',
        sourceTerm: 'Kuro',
        targetTerm: 'Kuro',
        pronounRule: '',
        note: '',
        locked: false,
      },
    ];

    const merged = mergeGlossaryUpdates(existing, [
      { source_term: 'senpai', target_term: 'Tiền bối', pronoun_rule: 'tôi / anh' },
      { source_term: 'kuro', target_term: 'Hắc', pronoun_rule: 'ta / ngươi' },
      { source_term: 'Shiro', target_term: 'Shiro', pronoun_rule: 'tớ / cậu' },
    ]);

    expect(merged).toHaveLength(3);
    // Locked entry must remain completely untouched
    expect(merged[0].targetTerm).toBe('Đàn anh');
    expect(merged[0].pronounRule).toBe('em / anh');
    // Unlocked entry keeps existing targetTerm and fills missing pronounRule
    expect(merged[1].targetTerm).toBe('Kuro');
    expect(merged[1].pronounRule).toBe('ta / ngươi');
    // New entry appended
    expect(merged[2].sourceTerm).toBe('Shiro');
  });
});

describe('naturalSortFiles', () => {
  it('sorts numeric filenames naturally (page_2 < page_10)', () => {
    const sorted = naturalSortFiles([
      { name: 'page_10.png' },
      { name: 'page_2.png' },
      { name: 'page_1.png' },
      { name: 'page_20.png' },
      { name: 'page_3.png' },
    ]);
    expect(sorted.map((f) => f.name)).toEqual([
      'page_1.png',
      'page_2.png',
      'page_3.png',
      'page_10.png',
      'page_20.png',
    ]);
  });
});
