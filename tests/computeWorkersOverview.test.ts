import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { HookFrame, button, fire, textContent } from './componentHarness';
import { adminApi } from '../src/api';
import { ComputeWorkersPage } from '../src/components/ComputeWorkersPage';
import type { ComputeWorkerView } from '../src/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the overview once and keeps its first worker selected when opening details', async () => {
  vi.stubGlobal('window', { setInterval: vi.fn(), clearInterval: vi.fn() });
  const first: ComputeWorkerView = {
    instanceId: 'worker-a',
    status: 'unseen',
    bootId: null,
    observedAt: null,
    receivedAt: null,
    ageMs: null,
    clockUncertain: false,
    gap: null,
    draining: false,
    snapshot: null,
    desired: null,
  };
  const second = { ...first, instanceId: 'worker-b' };
  const zero = { total: 0, encode: 0, probe: 0 };
  const since = '2026-04-01T00:00:00.000Z';
  const until = '2026-04-01T01:00:00.000Z';
  const summary = vi.spyOn(adminApi, 'getComputeSummary').mockResolvedValue({
    now: until,
    instances: { online: 0, stale: 0, offline: 0, unseen: 2 },
    aggregate: { usage: zero, applied: zero, hard: zero, waiting: zero, heldResources: 0 },
    outbox: { transcode: 0, media: 0, total: 0 },
    broker: { ready: null, unacknowledged: null },
    peaks: [],
  });
  const workers = vi
    .spyOn(adminApi, 'listComputeWorkers')
    .mockResolvedValueOnce({ workers: [first, second], total: 2, offset: 0 })
    .mockResolvedValue({ workers: [second, first], total: 2, offset: 0 });
  const history = vi
    .spyOn(adminApi, 'getComputeHistory')
    .mockResolvedValue({ since, until, points: [] });
  const detail = vi.spyOn(adminApi, 'getComputeWorker').mockResolvedValue(first);
  vi.spyOn(adminApi, 'listComputeLimits').mockResolvedValue({ changes: [] });

  const frame = new HookFrame();
  const render = () => frame.render(() => createElement(ComputeWorkersPage));
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  render();
  await flush();
  const overview = render();
  expect(textContent(overview)).toContain(first.instanceId);
  expect({
    summary: summary.mock.calls.length,
    workers: workers.mock.calls.length,
    history: history.mock.calls.length,
  }).toEqual({ summary: 1, workers: 1, history: 1 });
  expect(detail).not.toHaveBeenCalled();

  fire(button(overview, 'Worker 实例'), 'onClick');
  render();
  await flush();
  expect(textContent(render())).toContain(`实例 ${first.instanceId} 近 1 小时并发曲线`);
  expect(detail.mock.calls.map(([id]) => id)).toEqual([first.instanceId]);
});
