import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminApi, parseRouteJson } from '../src/api';

describe('provider route operations', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('accepts each of the six route operations and preserves the other draft fields', () => {
    const operations = [
      'chat',
      'image.generate',
      'video.generate',
      'audio.voices.list',
      'audio.tts',
      'audio.clone',
    ];
    for (const operation of operations) {
      const draft = { operation, paramSpec: { fixture: [1, 2, 3] }, enabled: false };
      expect(parseRouteJson(JSON.stringify(draft))).toEqual(draft);
    }
  });

  it('rejects malformed JSON, non-objects and unsupported operations before publishing', () => {
    expect(() => parseRouteJson('{')).toThrow(SyntaxError);
    for (const value of [null, [], 'chat', 7]) {
      expect(() => parseRouteJson(JSON.stringify(value))).toThrow('路由 JSON 必须为对象');
    }
    for (const value of [{}, { operation: 1 }, { operation: 'music.generate' }]) {
      expect(() => parseRouteJson(JSON.stringify(value))).toThrow('路由 JSON 的 operation 无效');
    }
  });

  it('sends only the model, operation and optional summary when deleting a route', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    await adminApi.deleteRoute('fixture/video', 'video.generate');
    await adminApi.deleteRoute('fixture/voice', 'audio.clone', '回退测试路由');

    expect(
      fetchMock.mock.calls.map(([path, init]) => ({
        path,
        method: init?.method,
        body: JSON.parse(String(init?.body)) as unknown,
      })),
    ).toEqual([
      {
        path: '/api/v1/admin/routes',
        method: 'DELETE',
        body: { rawModelId: 'fixture/video', operation: 'video.generate' },
      },
      {
        path: '/api/v1/admin/routes',
        method: 'DELETE',
        body: { rawModelId: 'fixture/voice', operation: 'audio.clone', summary: '回退测试路由' },
      },
    ]);
  });
});
