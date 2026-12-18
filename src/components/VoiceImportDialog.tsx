import { useState } from 'react';
import { voiceLibraryApi } from '../voiceLibrary';
import type { VoiceReceipt } from '../voiceLibrary';
import { VoiceDialog, voiceField } from './VoiceDialog';
import type { DialogActions } from './VoiceDialog';

const labels = {
  created: '新增',
  duplicate: '重复',
  failed: '失败',
};

function entryLabel(row: unknown) {
  if (!row || typeof row !== 'object') return '—';
  const name = 'name' in row && typeof row.name === 'string' ? row.name : '';
  const upstreamId =
    'upstreamId' in row && typeof row.upstreamId === 'string' ? row.upstreamId : '';
  return [name, upstreamId].filter(Boolean).join(' · ') || '—';
}

interface Report {
  rows: unknown[];
  results: VoiceReceipt[];
  published: boolean;
}

function ImportReport({ rows, results, published }: Report) {
  const [status, setStatus] = useState('');
  const counts = { created: 0, duplicate: 0, failed: 0 };
  const descriptions = {
    created: published ? '已上架' : '未上架',
    duplicate: '保留原资料',
    failed: '未提供原因',
  };
  for (const result of results) counts[result.status]++;
  const filtered = results.filter((result) => !status || result.status === status);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="font-medium">
          新增 {counts.created} 条 · 重复 {counts.duplicate} 条 · 失败 {counts.failed} 条
        </p>
        <select
          className={voiceField}
          aria-label="按导入结果筛选"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">全部结果</option>
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[50vh] overflow-auto rounded-lg border border-slate-200">
        <table className="w-full table-fixed text-left">
          <thead className="sticky top-0 bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="w-14 p-2">
                序号
              </th>
              <th scope="col" className="w-2/5 p-2">
                名称 / 上游 ID
              </th>
              <th scope="col" className="w-14 p-2">
                结果
              </th>
              <th scope="col" className="p-2">
                说明
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map(({ index, status, reason }) => (
              <tr key={index}>
                <td className="p-2 tabular-nums">{index + 1}</td>
                <td className="break-all p-2">{entryLabel(rows[index])}</td>
                <td
                  className={`p-2 font-medium ${status === 'failed' ? 'text-rose-700' : status === 'created' ? 'text-emerald-700' : 'text-slate-500'}`}
                >
                  {labels[status]}
                </td>
                <td className="break-all p-2">{reason || descriptions[status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && <p className="p-4 text-center text-slate-500">没有符合条件的结果</p>}
      </div>
    </>
  );
}

function parseItems(json: string): unknown[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('JSON 语法有误，请检查文件。');
  }
  if (
    !data ||
    typeof data !== 'object' ||
    !('items' in data) ||
    !Array.isArray(data.items) ||
    Object.keys(data).length !== 1
  ) {
    throw new Error('请使用示例格式，文件顶层只包含 items 数组。');
  }
  if (!data.items.length || data.items.length > 1000) {
    throw new Error('一次请导入 1–1000 条音色。');
  }
  return data.items;
}

export function VoiceImportDialog({
  onImported,
  onClose,
  onSessionExpired,
}: DialogActions & { onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [published, setPublished] = useState(false);
  const [report, setReport] = useState<Report | null>(null);

  async function importFile() {
    if (!file) return;
    if (file.size > 1024 * 1024) throw new Error('JSON 文件不能超过 1 MiB。');
    const bytes = await file.arrayBuffer();
    let json: string;
    try {
      json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error('文件不是有效的 UTF-8 编码，请以 UTF-8 重新保存后导入。');
    }
    const rows = parseItems(json);
    const { items } = await voiceLibraryApi.importJson(rows, published);
    setReport({ rows, results: items, published });
    onImported();
  }

  return (
    <VoiceDialog
      title={report ? '导入结果' : '批量导入音色'}
      onClose={onClose}
      onSessionExpired={onSessionExpired}
      submit={report ? undefined : { label: '确认导入', disabled: !file, run: importFile }}
    >
      {report ? (
        <ImportReport {...report} />
      ) : (
        <>
          <p className="leading-relaxed">
            选择包含 1–1000 条音色的 UTF-8 JSON 文件，含上架状态的请求最大 1 MiB。重复的上游 ID
            保留原资料和上架状态。
          </p>
          <div className="space-y-2 rounded-lg bg-slate-50 p-3">
            <p className="font-medium">JSON 示例</p>
            <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed">
              {
                '{\n  "items": [\n    { "upstreamId": "example-id", "name": "新闻女声", "tags": ["新闻"] }\n  ]\n}'
              }
            </pre>
            <p className="leading-relaxed text-slate-500">
              必填 upstreamId 和 name。可选 language、accent、gender、age、style、description
              和字符串数组 tags。
            </p>
          </div>
          <label className="flex items-center gap-2">
            <span>新增音色</span>
            <select
              aria-label="导入上架状态"
              className={voiceField}
              value={published ? 'published' : 'unpublished'}
              onChange={(event) => setPublished(event.target.value === 'published')}
            >
              <option value="unpublished">保存为未上架</option>
              <option value="published">直接上架</option>
            </select>
          </label>
          <input
            type="file"
            aria-label="选择音色 JSON 文件"
            accept=".json,application/json"
            className="w-full text-slate-600 file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-slate-300 file:px-3 file:py-2 file:font-medium"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </>
      )}
    </VoiceDialog>
  );
}
