import { describe, expect, it } from 'vitest';
import { planBatchMove } from './batchMove';
import { parseMarkdown } from './markdown';
import type { FavoriteFile } from './types';

function file(path: string, content: string): FavoriteFile {
  return { path, filename: path, content, sha: 'snapshot', tree: parseMarkdown(content) };
}

function children(node: FavoriteFile['tree'][number]) {
  if (!('children' in node)) throw new Error('Expected directory');
  return node.children;
}

describe('planBatchMove', () => {
  it('moves only the selected duplicate and targets the exact nested folder', () => {
    const source = file('bookmarks.md', [
      '* [A](dir)', '* * [Same](https://example.com): keep', '* * [Target](dir)',
      '* [B](dir)', '* * [Same](https://example.com): move', '* * [Target](dir)',
    ].join('\n'));
    const selected = children(source.tree[1])[0];
    const target = children(source.tree[0])[1];
    const plan = planBatchMove([source], [{ path: source.path, id: selected.id }], { path: source.path, folderId: target.id });
    expect(plan.count).toBe(1);
    expect(plan.changes.map(change => change.content)).toEqual([[
      '* [A](dir)', '* * [Same](https://example.com): keep', '* * [Target](dir)',
      '* * * [Same](https://example.com): move', '* [B](dir)', '* * [Target](dir)',
    ].join('\n')]);
  });

  it('combines bookmarks from several files and plans the destination write first', () => {
    const a = file('a.md', 'Intro\r\n* [A](https://a.example): note\r\n');
    const b = file('b.md', '* [Folder](dir)\n* * [B](https://b.example)\n');
    const target = file('target.md', '# Bookmarks\n');
    const plan = planBatchMove([a, b, target], [
      { path: a.path, id: a.tree[0].id }, { path: b.path, id: children(b.tree[0])[0].id },
    ], { path: target.path, folderId: null });
    expect(plan.count).toBe(2);
    expect(plan.changes.map(({ file, content }) => [file.path, content])).toEqual([
      ['target.md', '# Bookmarks\n* [A](https://a.example): note\n* [B](https://b.example)\n'],
      ['a.md', 'Intro\r\n'], ['b.md', '* [Folder](dir)\n'],
    ]);
  });

  it('does not rewrite a file when everything is already in the target', () => {
    const source = file('a.md', '* [A](https://a.example)\n');
    expect(planBatchMove([source], [{ path: source.path, id: source.tree[0].id }], { path: source.path, folderId: null })).toEqual({ count: 0, changes: [] });
  });

  it('reorders selected siblings as a group before an exact folder, or at the end', () => {
    const lines = ['* [A](https://a.example)', '* [First](dir)', '* * [Child](https://child.example)', '* [B](https://b.example)', '* [C](https://c.example)'];
    const source = file('a.md', lines.join('\n'));
    const selected = [source.tree[2], source.tree[0]].map(node => ({ path: source.path, id: node.id }));
    const target = { path: source.path, folderId: null };
    const before = planBatchMove([source], selected, { ...target, insertBeforeId: source.tree[1].id });
    expect(before.changes[0].content).toBe([lines[3], lines[0], lines[1], lines[2], lines[4]].join('\n'));
    const append = planBatchMove([source], selected, target);
    expect(append.changes[0].content).toBe([lines[1], lines[2], lines[4], lines[3], lines[0]].join('\n'));
    expect(() => planBatchMove([source], selected, { ...target, insertBeforeId: source.tree[0].id })).toThrow();
    expect(() => planBatchMove([source], selected, { ...target, insertBeforeId: children(source.tree[1])[0].id })).toThrow();
  });

  it('inserts a cross-file batch before a bookmark inside the target folder', () => {
    const source = file('a.md', '* [A](https://a.example)\n');
    const dest = file('b.md', '* [Folder](dir)\n* * [B](https://b.example)\n');
    const target = { path: dest.path, folderId: dest.tree[0].id, insertBeforeId: children(dest.tree[0])[0].id };
    const plan = planBatchMove([source, dest], [{ path: source.path, id: source.tree[0].id }], target);
    expect(plan.changes.map(change => change.content)).toEqual(['* [Folder](dir)\n* * [A](https://a.example)\n* * [B](https://b.example)\n', '']);
  });

  it('rejects stale selection and folder IDs', () => {
    const source = file('a.md', '* [A](https://a.example)');
    expect(() => planBatchMove([source], [{ path: source.path, id: 'old-id' }], { path: source.path, folderId: null })).toThrow();
    expect(() => planBatchMove([source], [], { path: source.path, folderId: source.tree[0].id })).toThrow();
  });
});
