import { describe, expect, it } from 'vitest';
import { parseBookmarkList, parseBookmarkSuggestions } from './bookmarkSuggestions';
import { ensureDirectoryPath, insertLinkToMarkdown } from './markdown';

const models = {
  file: '06-开发资源、API 与 代理.md', dir: '模型与资产平台', title: 'Models.dev',
  reason: '开源 AI 模型数据库。([models.dev](https://models.dev/))',
};
const noUrl = { ...models, title: 'workbuddy2api-hub', reason: '原仓库地址未能打开。([]())' };
const envelope = { object: 'chat.completion', choices: [{ message: { content: JSON.stringify([models, noUrl], null, 2) } }] };

describe('bookmark organization', () => {
  it('unwraps both live and pasted chat completions and reports missing URLs', () => {
    const expected = { kind: 'batch', items: [{ ...models, url: 'https://models.dev/' }], skipped: ['workbuddy2api-hub'] };
    expect(parseBookmarkSuggestions(envelope)).toEqual(expected);
    expect(parseBookmarkSuggestions(JSON.stringify(envelope, null, 2))).toEqual(expected);
  });

  it('accepts fenced arrays, prefers an explicit URL and preserves query parameters', () => {
    const url = 'https://example.com/item?q=one&ref=two';
    expect(parseBookmarkSuggestions(`\`\`\`json\n${JSON.stringify([{ ...models, url }])}\n\`\`\``))
      .toEqual({ kind: 'batch', items: [{ ...models, url }], skipped: [] });
  });

  it('supports a single suggestion without a URL and rejects malformed responses', () => {
    const single = { ...models, reason: '数据库' };
    expect(parseBookmarkSuggestions({ choices: [{ message: { content: JSON.stringify(single) } }] }))
      .toEqual({ kind: 'single', item: single });
    expect(() => parseBookmarkSuggestions({ choices: [{ message: { content: '[{' } }] })).toThrow();
  });

  it('classifies pasted Markdown and preserves original links even if the AI changes or omits URLs', () => {
    const source = parseBookmarkList([
      '* [ai-ip](https://store.xiu.ai/zh/ai-ip/)',
      '* [models.dev](https://models.dev/)',
      '* [waffo.ai](https://www.waffo.ai/zh?ref=GEFEI01)',
    ].join('\r\n'));
    expect(source).toHaveLength(3);
    const response = { choices: [{ message: { content: JSON.stringify({ items: [
      { ...models, id: 3 },
      { ...models, id: 1, title: '历史订单与订阅帮助', url: 'https://example.com/redirect' },
      { ...models, id: 999 },
    ] }) } }] };
    expect(parseBookmarkSuggestions(response, source)).toMatchObject({
      kind: 'batch',
      items: [{ url: 'https://www.waffo.ai/zh?ref=GEFEI01' }, { url: 'https://store.xiu.ai/zh/ai-ip/' }],
      skipped: ['models.dev'],
    });
    expect(parseBookmarkList(JSON.stringify([models]))).toEqual([]);
  });

  it('accepts long Markdown lists without silently dropping entries', () => {
    const list = Array.from({ length: 125 }, (_, index) => `* [项目 ${index}](https://example.com/repo/${index})`).join('\n');
    const source = parseBookmarkList(list);
    expect(source).toHaveLength(125);
    expect(source[124]).toEqual({ id: 125, title: '项目 124', url: 'https://example.com/repo/124' });
  });

  it('inserts into the specified nested path and creates missing subfolders', () => {
    const content = '* [其他](dir)\n* * [OCR](dir)\n* [图像与视觉](dir)';
    const path = '图像与视觉 > OCR';
    const withDir = ensureDirectoryPath(content, path);
    expect(insertLinkToMarkdown(withDir, path, 'Unlimited-OCR', 'https://example.com'))
      .toBe(`${content}\n* * [OCR](dir)\n* * * [Unlimited-OCR](https://example.com)`);
  });
});
