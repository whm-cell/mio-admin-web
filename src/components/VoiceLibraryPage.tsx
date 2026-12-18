import { FileUp, Play, Plus, RefreshCw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError } from '../api';
import { voiceLibraryApi } from '../voiceLibrary';
import type { Voice, VoiceLibrary } from '../voiceLibrary';
import { catalogErrorMessage } from './CreateModelModal';
import { VoiceAuditDialog } from './VoiceAuditDialog';
import { voiceButton, voiceField, voicePrimary } from './VoiceDialog';
import { VoiceEditor } from './VoiceEditor';
import { VoiceImportDialog } from './VoiceImportDialog';
import { VoicePlayer, VoiceUploadDialog } from './VoicePreview';

type Action = 'edit' | 'preview' | 'upload' | 'audit';
type Modal = 'create' | 'import' | { action: Action; voice: Voice };
const pageSize = 25;
const rowAction =
  'cursor-pointer rounded py-1 font-medium text-indigo-600 hover:text-indigo-800 disabled:cursor-default disabled:text-slate-400';

function VoiceTable({
  items,
  selected,
  toggle,
  publish,
  open,
}: {
  items: Voice[];
  selected: Set<string>;
  toggle: (id: string) => void;
  publish: (voice: Voice) => void;
  open: (action: Action, voice: Voice) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[52rem] table-fixed text-left text-xs text-slate-700">
        <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
          <tr>
            <th scope="col" className="w-10">
              <span className="sr-only">选择</span>
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              音色 / 上游 ID
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              语言 / 性别 / 年龄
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
            <tr
              key={voice.id}
              className={selected.has(voice.id) ? 'bg-indigo-50/60' : 'hover:bg-slate-50/70'}
            >
              <td className="pl-4">
                <input
                  type="checkbox"
                  aria-label={`选择 ${voice.name}（${voice.upstreamId}）`}
                  className="size-3.5 cursor-pointer accent-indigo-600"
                  checked={selected.has(voice.id)}
                  onChange={() => toggle(voice.id)}
                />
              </td>
              <th scope="row" className="px-3 py-3 font-normal">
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
              <td className="px-3 py-3 break-words text-slate-600">
                {[voice.language, voice.gender, voice.age].filter(Boolean).join(' · ') || '—'}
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
              </td>
              <td className="px-4 py-3">
                <div className="flex items-center gap-3 whitespace-nowrap">
                  <button type="button" className={rowAction} onClick={() => open('edit', voice)}>
                    编辑
                  </button>
                  <button type="button" className={rowAction} onClick={() => open('upload', voice)}>
                    {voice.hasPreview ? '替换试听' : '上传试听'}
                  </button>
                  <button type="button" className={rowAction} onClick={() => publish(voice)}>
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
}

const emptyFilters = { search: '', status: '' };

function VoiceDirectory({
  library,
  open,
  onPublish,
}: {
  library: VoiceLibrary;
  open: (modal: Modal) => void;
  onPublish: (target: Voice | Set<string>, published: boolean) => Promise<boolean>;
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(new Set<string>());
  function filter(next: Partial<Filters>) {
    setSelected(new Set());
    setFilters({ ...filters, ...next });
    setPage(1);
  }

  const query = filters.search.trim();
  const nameQuery = query.toLowerCase();
  const matches = library.items.filter(
    (voice) =>
      (!filters.status || voice.published === (filters.status === 'published')) &&
      (!query || voice.name.toLowerCase().includes(nameQuery) || voice.upstreamId.includes(query)),
  );
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages);
  const items = matches.slice((current - 1) * pageSize, current * pageSize);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  async function publish(target: Voice | Set<string>, published: boolean) {
    if (await onPublish(target, published)) setSelected(new Set());
  }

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
        <>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-2">
            <label className="flex cursor-pointer items-center gap-2 font-medium">
              <input
                type="checkbox"
                aria-label="全选筛选结果"
                className="size-3.5 cursor-pointer accent-indigo-600"
                checked={selected.size === matches.length}
                ref={(input) => {
                  if (input)
                    input.indeterminate = selected.size > 0 && selected.size < matches.length;
                }}
                onChange={(event) =>
                  setSelected(new Set(event.target.checked ? matches.map((v) => v.id) : []))
                }
              />
              全选筛选结果（{matches.length} 条）
            </label>
            <span className="tabular-nums text-slate-500" role="status">
              已选 {selected.size} 条
            </span>
            {selected.size > 0 && (
              <button type="button" className={rowAction} onClick={() => setSelected(new Set())}>
                清空选择
              </button>
            )}
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                className={voiceButton}
                disabled={!selected.size}
                onClick={() => publish(selected, true)}
              >
                批量上架
              </button>
              <button
                type="button"
                className={voiceButton}
                disabled={!selected.size}
                onClick={() => publish(selected, false)}
              >
                批量下架
              </button>
            </div>
          </div>
          <VoiceTable
            items={items}
            selected={selected}
            toggle={toggle}
            publish={(voice) => publish(voice, !voice.published)}
            open={(action, voice) => {
              if (action === 'edit') setSelected(new Set());
              open({ action, voice });
            }}
          />
        </>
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
  const [publishing, setPublishing] = useState(false);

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

  async function publish(target: Voice | Set<string>, published: boolean) {
    if (publishing) return false;
    setPublishing(true);
    setError('');
    setNotice('');
    try {
      const action = published ? '上架' : '下架';
      if (target instanceof Set) {
        const { updated } = await voiceLibraryApi.batch([...target], published);
        setLibrary(
          (current) =>
            current && {
              items: current.items.map((voice) =>
                target.has(voice.id) ? { ...voice, published } : voice,
              ),
            },
        );
        setNotice(`已${action} ${updated} 条音色。`);
      } else {
        const saved = await voiceLibraryApi.update(target.id, { published });
        onSaved(saved, `「${saved.name}」已${action}。`);
      }
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onSessionExpired();
      setError(catalogErrorMessage(err, '未收到操作结果，请刷新音色库核对。'));
      return false;
    } finally {
      setPublishing(false);
    }
  }

  function open(next: Modal) {
    setError('');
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
          <p className="mt-1 text-slate-500">
            上架的音色适用于用户可用的所有 MiniMax 文字转语音型号。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={voiceButton}
            disabled={loading || publishing}
            onClick={refresh}
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            刷新
          </button>
          <button
            type="button"
            className={voiceButton}
            disabled={!library || publishing}
            onClick={() => open('import')}
          >
            <FileUp className="size-3.5" aria-hidden="true" />
            批量导入
          </button>
          <button
            type="button"
            className={voicePrimary}
            disabled={!library || publishing}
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
      {library && (
        <fieldset
          className="min-w-0 disabled:opacity-70"
          disabled={publishing}
          aria-busy={publishing}
        >
          <VoiceDirectory
            key={library.items.length}
            library={library}
            open={open}
            onPublish={publish}
          />
        </fieldset>
      )}
      {modal === 'import' && <VoiceImportDialog {...actions} onImported={refresh} />}
      {library && (modal === 'create' || selected?.action === 'edit') && (
        <VoiceEditor {...actions} voice={selected?.voice ?? null} onSaved={onSaved} />
      )}
      {selected?.action === 'preview' && <VoicePlayer {...actions} voice={selected.voice} />}
      {selected?.action === 'upload' && (
        <VoiceUploadDialog {...actions} voice={selected.voice} onSaved={onSaved} />
      )}
      {selected?.action === 'audit' && <VoiceAuditDialog {...actions} voice={selected.voice} />}
    </div>
  );
}
