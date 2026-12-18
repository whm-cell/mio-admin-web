import { FileUp, Play, Plus, RefreshCw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoiceLibrary, VoiceModel } from '../voiceLibrary';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceAuditDialog, VoicePublishDialog } from './VoiceAuditDialog';
import { voiceButton, voiceField, voicePrimary } from './VoiceDialog';
import { VoiceEditor } from './VoiceEditor';
import { VoiceImportDialog } from './VoiceImportDialog';
import { VoicePlayer, VoiceUploadDialog } from './VoicePreview';

type Action = 'edit' | 'publish' | 'preview' | 'upload' | 'audit';
type Modal = 'create' | 'import' | { action: Action; voice: Voice };
const pageSize = 25;
const rowAction =
  'cursor-pointer rounded py-1 font-medium text-indigo-600 hover:text-indigo-800 disabled:cursor-default disabled:text-slate-400';

function modelLabel(model: VoiceModel) {
  const name = model.name && model.name !== model.modelId ? `${model.name} · ` : '';
  return `${name}${model.modelId}${model.enabled ? '' : '（已停用）'}`;
}

function VoiceTable({
  items,
  models,
  open,
}: {
  items: Voice[];
  models: Map<string, VoiceModel>;
  open: (action: Action, voice: Voice) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[52rem] table-fixed text-left text-xs text-slate-700">
        <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              音色 / 上游 ID
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              适用型号
            </th>
            <th scope="col" className="w-28 px-3 py-3 font-medium">
              试听与样本
            </th>
            <th scope="col" className="w-24 px-3 py-3 font-medium">
              上架状态
            </th>
            <th scope="col" className="w-56 px-4 py-3 font-medium">
              操作
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((voice) => (
            <tr key={voice.id} className="hover:bg-slate-50/70">
              <th scope="row" className="px-4 py-3 font-normal">
                <div className="truncate font-semibold text-slate-900" title={voice.name}>
                  {voice.name}
                </div>
                <code
                  className="mt-1 block truncate text-[11px] text-slate-500"
                  title={voice.upstreamId}
                >
                  {voice.upstreamId}
                </code>
              </th>
              <td className="px-3 py-3">
                {voice.models.length ? (
                  <div className="flex flex-wrap gap-1">
                    {voice.models.map(({ modelId, catalogModelKey }) => {
                      const model = models.get(catalogModelKey);
                      return (
                        <span
                          key={catalogModelKey}
                          title={model ? modelLabel(model) : `${modelId}（不在当前型号列表）`}
                          className={`max-w-full truncate rounded px-1.5 py-0.5 font-mono text-[11px] ${model?.enabled ? 'bg-slate-100 text-slate-700' : 'bg-amber-50 text-amber-800'}`}
                        >
                          {modelId}
                          {!model?.enabled && ' · 已停用'}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-slate-400">待核验</span>
                )}
              </td>
              <td className="px-3 py-2">
                <button
                  type="button"
                  className={`inline-flex items-center gap-1 ${rowAction}`}
                  disabled={!voice.hasPreview}
                  onClick={() => open('preview', voice)}
                >
                  <Play className="size-3" aria-hidden="true" />
                  {voice.hasPreview ? '试听' : '暂无试听'}
                </button>
                <div className="text-[11px] text-slate-500">
                  {voice.hasSample ? '短样本可用' : '无短样本'}
                </div>
              </td>
              <td className="px-3 py-3">
                <span
                  className={`inline-block rounded-full px-2 py-1 text-[11px] font-medium ${voice.published ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}
                >
                  {voice.published ? '已上架' : '未上架'}
                </span>
                {voice.unlinkedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => open('audit', voice)}
                    className="mt-1 block cursor-pointer text-[11px] text-amber-800 hover:underline"
                    title="查看未关联原因"
                  >
                    未关联 {voice.unlinkedCount} 条
                  </button>
                )}
              </td>
              <td className="px-4 py-3">
                <div className="flex items-center gap-3 whitespace-nowrap">
                  <button type="button" className={rowAction} onClick={() => open('edit', voice)}>
                    编辑
                  </button>
                  <button type="button" className={rowAction} onClick={() => open('upload', voice)}>
                    {voice.hasPreview ? '替换试听' : '上传试听'}
                  </button>
                  <button
                    type="button"
                    className={rowAction}
                    onClick={() => open('publish', voice)}
                    disabled={!voice.published && !voice.models.length}
                    title={
                      !voice.published && !voice.models.length
                        ? '请先在编辑中核验适配型号'
                        : undefined
                    }
                  >
                    {voice.published ? '下架' : '上架'}
                  </button>
                  <button type="button" className={rowAction} onClick={() => open('audit', voice)}>
                    变更记录
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Filters {
  search: string;
  status: string;
  model: string;
}

const emptyFilters = { search: '', status: '', model: '' };

function VoiceDirectory({
  library,
  open,
}: {
  library: VoiceLibrary;
  open: (modal: Modal) => void;
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  function filter(next: Partial<Filters>) {
    setFilters({ ...filters, ...next });
    setPage(1);
  }

  const models = new Map(library.models.map((model) => [model.catalogModelKey, model]));
  const query = filters.search.trim().toLowerCase();
  const matches = library.items.filter(
    (voice) =>
      (!filters.status || voice.published === (filters.status === 'published')) &&
      (!filters.model ||
        voice.models.some(({ catalogModelKey }) => catalogModelKey === filters.model)) &&
      (!query ||
        voice.name.toLowerCase().includes(query) ||
        voice.upstreamId.toLowerCase().includes(query)),
  );
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages);
  const items = matches.slice((current - 1) * pageSize, current * pageSize);

  return (
    <section aria-label="官方音色列表" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <label className="relative min-w-48 flex-1">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索名称或上游 ID"
            placeholder="搜索名称或上游 ID"
            className={`${voiceField} w-full pl-9`}
            value={filters.search}
            onChange={(event) => filter({ search: event.target.value })}
          />
        </label>
        <select
          className={`${voiceField} max-w-full sm:max-w-72`}
          aria-label="适用型号"
          value={filters.model}
          onChange={(event) => filter({ model: event.target.value })}
        >
          <option value="">全部型号</option>
          {library.models.map((model) => (
            <option key={model.catalogModelKey} value={model.catalogModelKey}>
              {modelLabel(model)}
            </option>
          ))}
        </select>
        <select
          className={voiceField}
          aria-label="上架状态"
          value={filters.status}
          onChange={(event) => filter({ status: event.target.value })}
        >
          <option value="">全部状态</option>
          <option value="published">已上架</option>
          <option value="unpublished">未上架</option>
        </select>
        <span className="px-2 tabular-nums text-slate-500" role="status">
          共 {matches.length} 条
        </span>
      </div>
      {items.length ? (
        <VoiceTable
          items={items}
          models={models}
          open={(action, voice) => open({ action, voice })}
        />
      ) : (
        <div className="border-t border-slate-100 py-12 text-center text-slate-500">
          {library.items.length ? (
            <>
              未找到符合条件的音色
              <button
                type="button"
                className={`${rowAction} ml-2`}
                onClick={() => filter(emptyFilters)}
              >
                清空筛选
              </button>
            </>
          ) : (
            '暂无官方音色，可手工新增或批量导入 JSON。'
          )}
        </div>
      )}
      {pages > 1 && (
        <footer className="flex items-center justify-end gap-3 border-t border-slate-100 px-4 py-2">
          <button
            type="button"
            disabled={current === 1}
            className={rowAction}
            onClick={() => setPage(current - 1)}
          >
            上一页
          </button>
          <span className="text-slate-500">
            第 {current} / {pages} 页
          </span>
          <button
            type="button"
            disabled={current === pages}
            className={rowAction}
            onClick={() => setPage(current + 1)}
          >
            下一页
          </button>
        </footer>
      )}
    </section>
  );
}

export function VoiceLibraryPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [library, setLibrary] = useState<VoiceLibrary | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);

  useEffect(() => {
    let active = true;
    voiceLibraryApi
      .list()
      .then((data) => {
        if (active) setLibrary(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
        setError(catalogErrorMessage(err, '无法加载音色库，请重试。'));
      });
    return () => {
      active = false;
    };
  }, [revision, onSessionExpired]);

  function refresh() {
    setError('');
    setNotice('');
    setLibrary(null);
    setRevision((value) => value + 1);
  }

  function onSaved(voice: Voice, message: string) {
    setLibrary((current) => {
      if (!current) return current;
      const items =
        modal === 'create'
          ? [voice, ...current.items]
          : current.items.map((item) => (item.id === voice.id ? voice : item));
      return { ...current, items };
    });
    setNotice(message);
    setModal(null);
  }

  function open(next: Modal) {
    setNotice('');
    setModal(next);
  }

  const actions = { onSessionExpired, onClose: () => setModal(null) };
  const selected = modal && typeof modal === 'object' ? modal : null;
  const loading = !library && !error;
  return (
    <div className="space-y-4 text-xs text-slate-700">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-slate-900">音色库</h1>
          <p className="mt-1 text-slate-500">管理平台共享的官方音色，按文字转语音型号核验适配。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={voiceButton} disabled={loading} onClick={refresh}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            刷新
          </button>
          <button
            type="button"
            className={voiceButton}
            disabled={!library}
            onClick={() => open('import')}
          >
            <FileUp className="size-3.5" aria-hidden="true" />
            批量导入
          </button>
          <button
            type="button"
            className={voicePrimary}
            disabled={!library}
            onClick={() => open('create')}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            新增音色
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className="rounded-md bg-rose-50 p-3 text-rose-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="break-all text-emerald-700">
          {notice}
        </p>
      )}
      {loading && (
        <p role="status" className="text-slate-500">
          正在加载音色库…
        </p>
      )}
      {library && <VoiceDirectory key={library.items.length} library={library} open={open} />}
      {modal === 'import' && <VoiceImportDialog {...actions} onImported={refresh} />}
      {library && (modal === 'create' || selected?.action === 'edit') && (
        <VoiceEditor
          {...actions}
          voice={selected?.voice ?? null}
          models={library.models}
          onSaved={onSaved}
        />
      )}
      {library && selected?.action === 'publish' && (
        <VoicePublishDialog
          {...actions}
          voice={selected.voice}
          models={library.models}
          onSaved={onSaved}
        />
      )}
      {selected?.action === 'preview' && <VoicePlayer {...actions} voice={selected.voice} />}
      {selected?.action === 'upload' && (
        <VoiceUploadDialog {...actions} voice={selected.voice} onSaved={onSaved} />
      )}
      {selected?.action === 'audit' && <VoiceAuditDialog {...actions} voice={selected.voice} />}
    </div>
  );
}
