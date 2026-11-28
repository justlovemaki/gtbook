import { safeExtractContent } from './ai';

export type BookmarkSuggestion = { file: string; dir: string; title: string; reason: string };
export type BatchBookmarkSuggestion = BookmarkSuggestion & { url: string };

type Suggestions =
  | { kind: 'single'; item: BookmarkSuggestion & { url?: string } }
  | { kind: 'batch'; items: BatchBookmarkSuggestion[]; skipped: string[] };

function asObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

export function getBookmarkUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim()) || /[\s<>]/.test(value.trim())) return;
  try {
    new URL(value.trim());
    // Parentheses are delimiters in the repository's Markdown format.
    return value.trim().replace(/\(/g, '%28').replace(/\)/g, '%29');
  } catch {
    return undefined;
  }
}

export function parseBookmarkList(input: string): { id: number; title: string; url: string }[] {
  const lines = safeExtractContent(input).split(/\r?\n/).filter(line => line.trim());
  const links = [];
  for (const line of lines) {
    const match = line.match(/^\s*(?:[*+-]\s+)?\[([^\]]+)\]\((.+)\)\s*$/);
    const title = match?.[1].trim();
    const url = getBookmarkUrl(match?.[2]);
    if (!title || !url) return [];
    links.push({ id: links.length + 1, title, url });
  }
  return links;
}

function parseContent(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return JSON.parse(safeExtractContent(value)) as unknown;
  }
}

export function parseBookmarkSuggestions(input: unknown, source: ReturnType<typeof parseBookmarkList> = []): Suggestions {
  const payload = parseContent(input);
  const choices = asObject(payload)?.choices;
  const message = Array.isArray(choices) ? asObject(asObject(choices[0])?.message) : undefined;
  const content = Array.isArray(choices) ? parseContent(message?.content) : payload;
  const data = asObject(content)?.items ?? content;
  const isBatch = Array.isArray(data);
  if (source.length && !isBatch) throw new Error('Expected batch bookmark suggestions');
  const rows: unknown[] = isBatch ? data : [data];
  if (!rows.length) throw new Error('Empty bookmark suggestions');

  const items: BatchBookmarkSuggestion[] = [];
  const skipped: string[] = [];
  const remaining = new Map(source.map(link => [link.id, link]));
  for (const [index, row] of rows.entries()) {
    const fields = asObject(row);
    const file = typeof fields?.file === 'string' ? fields.file.trim() : '';
    const dir = typeof fields?.dir === 'string' ? fields.dir.trim() : '';
    const title = typeof fields?.title === 'string' ? fields.title.trim().replace(/[\r\n]+/g, ' ') : '';
    const reason = typeof fields?.reason === 'string' ? fields.reason.trim().replace(/[\r\n]+/g, ' ') : '';
    if (!/^[^/\\?#%\x00-\x1f]+\.md$/i.test(file) || !dir || /[\r\n]/.test(dir) || !title) {
      if (!isBatch) throw new Error('Invalid bookmark suggestion');
      if (!source.length) skipped.push(title || `#${index + 1}`);
      continue;
    }

    const sourceLink = reason.match(/\(\[[^\]]*\]\((https?:\/\/\S+?)\)\)\s*$/i)?.[1];
    const url = getBookmarkUrl(fields?.url) ?? getBookmarkUrl(sourceLink);
    const item = { file, dir, title, reason };
    if (!isBatch) return { kind: 'single', item: { ...item, url } };
    if (source.length) {
      const id = fields?.id;
      const original = typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id))
        ? remaining.get(Number(id))
        : [...remaining.values()].find(link => link.url === url);
      if (original) {
        items.push({ ...item, url: original.url });
        remaining.delete(original.id);
      }
    } else if (url) items.push({ ...item, url });
    else skipped.push(title);
  }
  return { kind: 'batch', items, skipped: [...skipped, ...[...remaining.values()].map(link => link.title)] };
}
