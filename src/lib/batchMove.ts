import type { Bookmark, Directory, FavoriteFile } from './types';

export type BookmarkLocation = { path: string; id: string };
export type FolderLocation = { path: string; folderId: string | null; insertBeforeId?: string };

function indexLines(file: FavoriteFile) {
  const nodes: (Bookmark | Directory)[] = [];
  const parents = new Map<string, string | null>();
  const visit = (list: typeof nodes, parent: string | null) => {
    for (const node of list) {
      nodes.push(node);
      parents.set(node.id, parent);
      if ('children' in node) visit(node.children, node.id);
    }
  };
  visit(file.tree, null);
  const lines = file.content.split(/\r?\n/);
  const entries = lines.flatMap((line, index) => {
    const match = line.match(/^((?:\s*\*+\s*)+)\[(.*?)\]\((.*?)\)/);
    return match ? [{ index, level: (match[1].match(/\*/g) || []).length, title: match[2], url: match[3], text: line.slice(match[1].length) }] : [];
  });
  if (entries.length !== nodes.length || nodes.some((node, i) => node.title !== entries[i].title ||
    ('children' in node ? 'dir' : node.url) !== entries[i].url || node.level !== entries[i].level)) {
    throw new Error('Bookmark tree is out of date');
  }
  return { lines, entries, parents, positions: new Map(nodes.map((node, i) => [node.id, i])), removed: new Set<number>(), eol: file.content.includes('\r\n') ? '\r\n' : '\n' };
}

export function planBatchMove(files: FavoriteFile[], selected: BookmarkLocation[], target: FolderLocation) {
  const byPath = new Map(files.map(file => [file.path, file]));
  const indexed = new Map<string, ReturnType<typeof indexLines>>();
  const load = (path: string) => {
    const existing = indexed.get(path);
    if (existing) return existing;
    const file = byPath.get(path);
    if (!file) throw new Error('Bookmark file no longer exists');
    const parsed = indexLines(file);
    indexed.set(path, parsed);
    return parsed;
  };
  const dest = load(target.path);
  const folder = target.folderId === null ? -1 : dest.positions.get(target.folderId);
  if (folder === undefined || (folder !== -1 && dest.entries[folder].url !== 'dir')) throw new Error('Target folder no longer exists');
  const level = folder === -1 ? 0 : dest.entries[folder].level;
  let end = folder + 1;
  while (end < dest.entries.length && dest.entries[end].level > level) end++;
  let insertAt = folder === -1
    ? dest.lines.length - (dest.lines.at(-1) === '' ? 1 : 0)
    : dest.entries[end - 1].index + 1;
  if (target.insertBeforeId !== undefined) {
    const anchor = dest.positions.get(target.insertBeforeId);
    if (anchor === undefined || dest.parents.get(target.insertBeforeId) !== target.folderId ||
        selected.some(item => item.path === target.path && item.id === target.insertBeforeId)) {
      throw new Error('Invalid insertion position');
    }
    insertAt = dest.entries[anchor].index;
  }

  const added: string[] = [];
  for (const bookmark of selected) {
    const source = load(bookmark.path);
    const position = source.positions.get(bookmark.id);
    if (position === undefined || source.entries[position].url === 'dir') throw new Error('Selected bookmark no longer exists');
    const entry = source.entries[position];
    if (source.removed.has(entry.index)) continue;
    source.removed.add(entry.index);
    added.push(`${'* '.repeat(level + 1)}${entry.text}`);
  }

  if (!added.length) return { count: 0, changes: [] };
  const changes = [...indexed].flatMap(([path, source]) => {
    if (source !== dest && !source.removed.size) return [];
    const lines = source.lines.flatMap((line, index) => [
      ...(source === dest && index === insertAt ? added : []),
      ...(source.removed.has(index) ? [] : [line]),
    ]);
    if (source === dest && insertAt === source.lines.length) lines.push(...added);
    const file = byPath.get(path)!;
    const content = lines.join(source.eol);
    return content === file.content ? [] : [{ file, content }];
  });
  return { count: changes.length ? added.length : 0, changes };
}
