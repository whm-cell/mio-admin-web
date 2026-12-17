import { afterEach, describe, expect, it, vi } from 'vitest';
import { HookFrame, allElements, button, element, fire, textContent } from './componentHarness';
import { drawer, jsonField, rawModelId, template, unroutedModel } from './routeEditorFixtures';
import { json, pendingResponse, templatesResponse } from './modelFixtures';
import { TemplatesPage } from '../src/components/TemplatesPage';
import { BatchApplyTemplateModal } from '../src/components/BatchApplyTemplateModal';
import { templatesForModels } from '../src/components/mediaProtocols';
import type { MediaProtocol, RouteTemplateItem } from '../src/types';

const video: MediaProtocol = {
  operation: 'video.generate',
  templateKey: 'fixture-video',
  modelIds: [rawModelId],
  driver: 'fixture-video-driver',
  submitPath: '/fixture/submit',
  queryPathTemplate: '/fixture/tasks/{task_id}',
  supportedModes: ['text_to_video', 'first_frame', 'start_end', 'full', 'video_ref', 'video_edit'],
  requiredInputs: ['首尾帧和混合参考互斥'],
  runtimeAvailable: true,
};

const image: MediaProtocol = {
  operation: 'image.generate',
  templateKey: 'fixture-image',
  modelIds: [rawModelId],
  driver: 'fixture-registered-image',
  submitPath: '/fixture/{model}:generateContent',
  queryPathTemplate: null,
  supportedModes: ['generate', 'edit'],
  requiredInputs: ['编辑时提供参考图'],
  runtimeAvailable: true,
};

function fixture(p: MediaProtocol): RouteTemplateItem {
  const base = template(p.operation);
  const paramSpec =
    p.operation === 'image.generate'
      ? {
          supportedOperations: p.supportedModes,
          maxReferenceImages: 3,
          maxN: 1,
          allowGenerateReferences: true,
          allowedInputImageTypes: ['image/png'],
          requiresAsync: false,
          async: null,
          allowedSizes: ['1K'],
        }
      : {
          supportedModes: p.supportedModes,
          parameters: {
            durations: [-1, 2, 3],
            maxImages: 1,
            maxInputs: 1,
            allowedInputMedia: { image: ['image/png'], audio: [], video: [] },
          },
        };
  return {
    ...base,
    id: p.templateKey,
    templateKey: p.templateKey,
    label: p.templateKey,
    driver: p.driver,
    routeTemplate: {
      ...base.routeTemplate,
      driver: p.driver,
      submitPath: p.submitPath,
      editPath: null,
      queryPathTemplate: p.queryPathTemplate,
      paramSpec,
    },
  };
}

const previewPath = '/api/v1/admin/routes/preview';
function openEditor(p: MediaProtocol) {
  const category = p.operation === 'video.generate' ? 'video' : 'image';
  return drawer(
    { ...unroutedModel, category, userVerifiedVideoCount: 0 },
    [template(p.operation), fixture(p)],
    undefined,
    [p],
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('model-bound media protocols', () => {
  it('selects the matching template and controls automatic duration via the declared list', async () => {
    const ui = openEditor(video);
    expect(textContent(ui.view())).toContain('首尾帧和混合参考互斥');
    expect(textContent(ui.view())).toContain('已验证用户 0 人');
    expect(textContent(ui.view())).not.toContain('数据库模板');
    expect(element(ui.view(), (e) => e.props['aria-label'] === '视频协议驱动').props.value).toBe(
      video.driver,
    );
    const input = element(ui.view(), (e) => e.props['aria-label'] === '允许时长');
    expect(input.props.value).toBe('2, 3');
    fire(input, 'onChange', { target: { value: '3, 4' } });
    const refLabel = element(
      ui.view(),
      (e) => e.type === 'label' && textContent(e.props.children) === '参考模式允许智能时长',
    );
    fire(
      element(refLabel, (e) => e.type === 'input'),
      'onChange',
      { target: { checked: true } },
    );
    const refInput = () => element(ui.view(), (e) => e.props['aria-label'] === '参考模式专属时长');
    fire(refInput(), 'onChange', { target: { value: '3' } });
    expect(refInput().props.value).toBe('3');
    fire(refInput(), 'onChange', { target: { value: '' } });
    fire(button(ui.view(), '首帧图生'), 'onClick');
    ui.fetchMock.mockResolvedValueOnce(json(video));
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const confirm = () => button(ui.view(), '确认发布并写入版本历史');
    expect(confirm().props.disabled).toBe(true);
    fire(confirm(), 'onClick');
    expect(ui.requests()).toHaveLength(1);
    expect(ui.requests()[0]).toMatchObject({
      path: previewPath,
      method: 'POST',
      body: {
        route: {
          rawModelId,
          driver: video.driver,
          submitPath: video.submitPath,
          queryPathTemplate: video.queryPathTemplate,
          paramSpec: {
            parameters: { durations: [-1, 3, 4], referenceDurations: [-1] },
            supportedModes: video.supportedModes.filter((mode) => mode !== 'first_frame'),
          },
        },
      },
    });
    await vi.waitFor(() => expect(confirm().props.disabled).toBe(false));
    expect(textContent(ui.view())).toContain('协议预检通过');
    expect(textContent(ui.view())).toContain('仅校验配置，未调用生成接口，无扣费');
    expect(textContent(ui.view())).toContain('暂无有效实测记录');
    expect(textContent(ui.view())).toContain('GET ' + video.queryPathTemplate);
    fire(confirm(), 'onClick');
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledOnce());
    expect(ui.requests()[1]).toEqual({
      path: '/api/v1/admin/routes',
      method: 'POST',
      body: ui.requests()[0]?.body,
    });
  });

  it.each([
    ['first_frame', '首帧图生'],
    ['avatar', '数字人'],
  ])(
    'limits the form to %s and shows the required inputs returned by the server',
    (mode, label) => {
      const ui = openEditor({ ...video, supportedModes: [mode], requiredInputs: ['需要授权素材'] });
      expect(button(ui.view(), label).props).toMatchObject({
        'aria-pressed': true,
        disabled: true,
      });
      expect(textContent(ui.view())).not.toContain('文生视频');
      expect(textContent(ui.view())).toContain('需要授权素材');
    },
  );

  it('preserves a shared-endpoint edit operation, caps and model-specific image spec', async () => {
    const ui = openEditor(image);
    expect(element(ui.view(), (e) => e.props['aria-label'] === '提交路径').props.readOnly).toBe(
      true,
    );
    const input = element(ui.view(), (e) => e.props['aria-label'] === '最大参考图张数');
    expect(input.props.max).toBe(3);
    fire(input, 'onChange', { target: { value: '2' } });
    ui.fetchMock.mockResolvedValueOnce(json(image));
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('图片编辑'));
    expect(ui.requests()[0]).toMatchObject({
      path: previewPath,
      body: {
        route: {
          submitPath: image.submitPath,
          editPath: null,
          queryPathTemplate: null,
          paramSpec: {
            maxN: 1,
            maxReferenceImages: 2,
            allowGenerateReferences: true,
            supportedOperations: ['generate', 'edit'],
            async: null,
            allowedInputImageTypes: ['image/png'],
          },
        },
      },
    });
  });

  it('does not change a saved route and blocks rejected JSON, even after a stale successful response', async () => {
    const baseline = { ...fixture(video).routeTemplate, driver: 'old-protocol', enabled: false };
    const ui = drawer(
      { ...unroutedModel, category: 'video', videoRoute: baseline },
      [fixture(video)],
      undefined,
      [video],
    );
    expect(textContent(ui.view())).toContain('路由已停用');
    expect(textContent(ui.view())).toContain('当前草稿与型号要求不符');
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject(baseline);
    const stale = pendingResponse();
    ui.fetchMock.mockReturnValueOnce(stale.promise);
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    const confirm = () => button(ui.view(), '确认发布并写入版本历史');
    expect(confirm().props.disabled).toBe(true);
    fire(jsonField(ui.view()), 'onChange', {
      target: {
        value: JSON.stringify({ ...baseline, rawModelId: 'wrong-id', driver: 'new-invalid' }),
      },
    });
    ui.fetchMock.mockResolvedValueOnce(
      json({ error: { code: 'ROUTE_INVALID', message: 'unsupported mode' } }, 400),
    );
    fire(button(ui.view(), '预览差异并发布路由'), 'onClick');
    await vi.waitFor(() => expect(textContent(ui.view())).toContain('unsupported mode'));
    expect(ui.fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    stale.finish(json(video));
    await stale.promise;
    expect(confirm().props.disabled).toBe(true);
    fire(confirm(), 'onClick');
    expect(ui.requests().map((r) => r.path)).toEqual([previewPath, previewPath]);
    expect(ui.requests()[1]?.body).toMatchObject({ route: { rawModelId, driver: 'new-invalid' } });
  });

  it('uses the exact model ID even without a category, with no fallback to other protocols', () => {
    const known = drawer(
      { ...unroutedModel, category: null },
      [template('image.generate'), fixture(video)],
      undefined,
      [video],
    );
    expect(
      element(known.view(), (node) => node.props['aria-label'] === '视频协议驱动').props.value,
    ).toBe(video.driver);
    const unknown = drawer(
      { ...unroutedModel, category: 'video', rawModelId: rawModelId + '-other' },
      [fixture(video), template('video.generate')],
      undefined,
      [video],
    );
    expect(textContent(unknown.view())).not.toContain(video.templateKey);
    expect(textContent(unknown.view())).toContain(template('video.generate').label);
  });

  it('excludes unbound copies and their hints, leaving saved image routes editable after template deletion', () => {
    const copy = fixture({ ...image, templateKey: 'copy-for-larger-model' });
    copy.routeTemplate.paramSpec = {
      ...(copy.routeTemplate.paramSpec as Record<string, unknown>),
      maxReferenceImages: 14,
      allowedSizes: ['1K', '4K'],
    };
    copy.uiHints.recommendedSizes = ['4K'];
    const original = fixture(image);
    const normal = drawer(unroutedModel, [copy, original], undefined, [image]);
    expect(textContent(normal.view())).not.toContain(copy.label);
    expect(textContent(normal.view())).not.toContain('4K');
    expect(
      element(normal.view(), (e) => e.props['aria-label'] === '最大参考图张数').props.max,
    ).toBe(3);

    const missing = drawer(unroutedModel, [copy], undefined, [image]);
    expect(textContent(missing.view())).toContain('缺少对应快捷模板');
    expect(jsonField(missing.view()).props.value).toBe('');

    const existing = drawer(
      { ...unroutedModel, imageRoute: original.routeTemplate },
      [copy],
      undefined,
      [image],
    );
    expect(textContent(existing.view())).not.toContain('4K');
    fire(
      element(existing.view(), (e) => e.props['aria-label'] === '最大参考图张数'),
      'onChange',
      { target: { value: '2' } },
    );
    fire(button(existing.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(existing.view()).props.value))).toMatchObject({
      paramSpec: {
        maxReferenceImages: 2,
        allowedSizes: ['1K'],
        supportedOperations: ['generate', 'edit'],
      },
    });
  });

  it.each([
    { name: 'missing template', items: [], protocols: [video] },
    {
      name: 'renamed copy',
      items: [fixture({ ...video, templateKey: 'custom-copy' })],
      protocols: [video],
    },
    { name: 'unavailable catalogue', items: [], protocols: undefined },
  ])(
    'preserves automatic duration when editing a saved route with $name',
    ({ items, protocols }) => {
      const ui = drawer(
        { ...unroutedModel, category: 'video', videoRoute: fixture(video).routeTemplate },
        items,
        undefined,
        protocols,
      );
      const fixed = element(ui.view(), (e) => e.props['aria-label'] === '允许时长');
      expect(fixed.props.value).toBe('2, 3');
      expect(
        allElements(ui.view())
          .filter((e) => e.type === 'label')
          .map((e) => textContent(e.props.children)),
      ).toContain('允许智能时长');
      fire(fixed, 'onChange', { target: { value: '3, 5' } });
      fire(button(ui.view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject({
        paramSpec: { parameters: { durations: [-1, 3, 5] } },
      });
    },
  );

  it.each([
    { name: 'matching template', items: [fixture(video)] },
    { name: 'missing template', items: [] },
    { name: 'renamed template', items: [fixture({ ...video, templateKey: 'renamed' })] },
  ])('retains saved automatic reference duration with a $name', ({ items }) => {
    const videoRoute = fixture(video).routeTemplate;
    videoRoute.paramSpec = {
      supportedModes: video.supportedModes,
      parameters: { durations: [5], referenceDurations: [-1, 5] },
    };
    const ui = drawer({ ...unroutedModel, category: 'video', videoRoute }, items, undefined, [
      video,
    ]);
    const fixed = element(ui.view(), (e) => e.props['aria-label'] === '参考模式专属时长');
    expect(fixed.props.value).toBe('5');
    expect(textContent(ui.view())).toContain('参考模式允许智能时长');
    fire(fixed, 'onChange', { target: { value: '5, 10' } });
    fire(button(ui.view(), 'JSON'), 'onClick');
    expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject({
      paramSpec: { parameters: { durations: [5], referenceDurations: [-1, 5, 10] } },
    });
  });

  it.each([
    { before: [], checked: true, after: [-1] },
    { before: [-1], checked: false, after: [] },
    { before: [5], checked: true, after: [-1, 5] },
    { before: [-1, 5], checked: false, after: [5] },
  ])(
    'toggles automatic reference duration from $before to $after',
    ({ before, checked, after }) => {
      const item = fixture(video);
      item.routeTemplate.paramSpec = {
        supportedModes: video.supportedModes,
        parameters: { durations: [5], referenceDurations: [-1] },
      };
      const videoRoute = {
        ...item.routeTemplate,
        paramSpec: {
          supportedModes: video.supportedModes,
          parameters: { durations: [5], referenceDurations: before },
        },
      };
      const ui = drawer({ ...unroutedModel, category: 'video', videoRoute }, [item], undefined, [
        video,
      ]);
      const label = element(
        ui.view(),
        (e) => e.type === 'label' && textContent(e.props.children) === '参考模式允许智能时长',
      );
      const checkbox = element(label, (e) => e.type === 'input' && e.props.type === 'checkbox');
      expect(checkbox.props.checked).toBe(!checked);
      fire(checkbox, 'onChange', { target: { checked } });
      fire(button(ui.view(), 'JSON'), 'onClick');
      expect(JSON.parse(String(jsonField(ui.view()).props.value))).toMatchObject({
        paramSpec: { parameters: { durations: [5], referenceDurations: after } },
      });
    },
  );

  it('never substitutes another model-specific template using the same endpoint', () => {
    const other = { ...image, templateKey: 'other', modelIds: ['other-id'] };
    const ordinary = template('image.generate');
    const chat = template('chat');
    const library = [fixture(other), ordinary, fixture(image), chat];
    expect(templatesForModels(library, [image, other], [{ rawModelId }])).toEqual([fixture(image)]);
    expect(
      templatesForModels(library, [image, other], [{ rawModelId }, { rawModelId: 'other-id' }]),
    ).toEqual([]);
    expect(
      templatesForModels(library, [image, other], [{ rawModelId: rawModelId + '-unknown' }]),
    ).toEqual([ordinary, chat]);
    expect(templatesForModels([chat], [image], [{ rawModelId }])).toEqual([]);
  });

  it('disables batch application and suggests grouping when no template is shared', () => {
    const protocols = [
      { ...image, templateKey: 'flash', modelIds: ['gemini-2.5-flash-image'] },
      { ...image, templateKey: 'pro', modelIds: ['gemini-3-pro-image-preview'] },
    ];
    const view = new HookFrame().render(() =>
      BatchApplyTemplateModal({
        targets: protocols.map((p) => ({ ...unroutedModel, rawModelId: p.modelIds[0] })),
        templates: [...protocols.map(fixture), template('chat'), template('audio.tts')],
        mediaProtocols: protocols,
        onClose: vi.fn(),
        onPublished: vi.fn(),
      }),
    );
    const select = element(view, (e) => e.type === 'select');
    expect(select.props.disabled).toBe(true);
    expect(allElements(select).filter((e) => e.type === 'option')).toHaveLength(0);
    expect(button(view, '确认批量套用 (2)').props.disabled).toBe(true);
    expect(textContent(view)).toContain(
      '所选模型无共同适用的快捷模板，请按型号或协议分组后再批量套用。',
    );
  });

  it('presents registered protocols on the templates page without contacting suppliers', async () => {
    const frame = new HookFrame();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        json({ ...templatesResponse, items: [fixture(video)], mediaProtocols: [video] }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const view = () => frame.render(TemplatesPage);
    view();
    await vi.waitFor(() => expect(textContent(view())).toContain('按型号查看媒体协议'));
    const content = textContent(view());
    for (const value of [
      rawModelId,
      'POST ' + video.submitPath,
      'GET ' + video.queryPathTemplate,
      '视频编辑',
      '驱动可执行',
    ])
      expect(content).toContain(value);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/v1/admin/templates']);
  });

  it('sends a single atomic batch only for a shared template and displays its failing row', async () => {
    const frame = new HookFrame();
    const shared = { ...video, modelIds: [rawModelId, 'fixture-prime'] };
    const targets = shared.modelIds.map((id) => ({ ...unroutedModel, rawModelId: id }));
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        json({ error: { code: 'ROUTE_INVALID', message: 'row 2 invalid' } }, 400),
      );
    vi.stubGlobal('fetch', fetchMock);
    const onPublished = vi.fn();
    const view = () =>
      frame.render(() =>
        BatchApplyTemplateModal({
          targets,
          templates: [template('video.generate'), fixture(shared)],
          mediaProtocols: [shared],
          onClose: vi.fn(),
          onPublished,
        }),
      );
    expect(
      allElements(view())
        .filter((e) => e.type === 'option')
        .map((e) => e.props.value),
    ).toEqual([shared.templateKey]);
    fire(
      element(view(), (e) => e.type === 'form'),
      'onSubmit',
      { preventDefault() {} },
    );
    await vi.waitFor(() => expect(textContent(view())).toContain('row 2 invalid'));
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/v1/admin/routes']);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      routes: shared.modelIds.map((id) => ({ rawModelId: id, driver: shared.driver })),
    });
    expect(onPublished).not.toHaveBeenCalled();
  });
});
