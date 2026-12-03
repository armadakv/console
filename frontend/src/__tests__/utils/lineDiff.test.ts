import { lineDiff, valueDiff } from '@/utils/lineDiff';

describe('lineDiff', () => {
  it('marks kept, removed and added lines', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'del', text: 'b' },
      { type: 'add', text: 'x' },
      { type: 'same', text: 'c' },
    ]);
  });

  it('handles empty sides', () => {
    expect(lineDiff('', 'a')).toEqual([
      { type: 'del', text: '' },
      { type: 'add', text: 'a' },
    ]);
  });

  it('gives up on very large inputs', () => {
    const big = Array.from({ length: 1000 }, (_, i) => String(i)).join('\n');
    expect(lineDiff(big, big + '\nx')).toBeNull();
  });
});

describe('valueDiff', () => {
  it('pretty-prints JSON before diffing', () => {
    const { json, lines } = valueDiff('{"a":1,"b":2}', '{"a":1,"b":3}');
    expect(json).toBe(true);
    expect(lines).toContainEqual({ type: 'same', text: '  "a": 1,' });
    expect(lines).toContainEqual({ type: 'del', text: '  "b": 2' });
    expect(lines).toContainEqual({ type: 'add', text: '  "b": 3' });
  });

  it('falls back to a text diff', () => {
    expect(valueDiff('{"a":1}', 'plain').json).toBe(false);
  });

  it('diffs raw text when JSON would lose number precision', () => {
    const r = valueDiff('{"id":9007199254740992}', '{"id":9007199254740993}');
    expect(r.json).toBe(false);
    expect(r.lines?.map((l) => l.type)).toEqual(['del', 'add']);
  });
});
