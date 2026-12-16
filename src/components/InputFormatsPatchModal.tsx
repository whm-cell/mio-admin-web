import { useState } from 'react';
import { adminApi, ApiClientError } from '../api';
import type { InputFormatsPatch } from '../inputFormatTypes';
import { formatButton, InputFormatsDialog, previewFormats } from './InputFormatsDialog';
import type { FormatDialogActions, FormatRow } from './InputFormatsDialog';

function parsePatch(text: string): InputFormatsPatch | null {
  const value: unknown = JSON.parse(text);
  if (
    !value ||
    typeof value !== 'object' ||
    !('schemaVersion' in value) ||
    value.schemaVersion !== 1 ||
    !('items' in value) ||
    !Array.isArray(value.items)
  ) {
    return null;
  }
  // Preserve every field for the server's strict preview, including unknown keys.
  return value as InputFormatsPatch;
}

function downloadPatch(json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = 'model-input-formats.json';
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function InputFormatsPatchModal(actions: FormatDialogActions) {
  const [exported, setExported] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [rows, setRows] = useState<FormatRow[] | null>(null);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const json = draft ?? exported;
  const busy = !!progress;

  function begin(text: string) {
    setMessage('');
    setError('');
    setProgress(text);
  }

  async function exportJson() {
    begin('正在导出…');
    try {
      const patch = await adminApi.exportInputFormats();
      const data = JSON.stringify(patch, null, 2);
      setExported(data);
      downloadPatch(data);
      setMessage(`已导出 ${patch.items.length} 条路由`);
    } catch (error) {
      setError(
        error instanceof ApiClientError ? error.message : '导出失败，请重试或复制已加载的 JSON。',
      );
    } finally {
      setProgress('');
    }
  }

  async function copyJson() {
    begin('正在复制…');
    try {
      await navigator.clipboard.writeText(exported);
      setMessage('已复制导出的 JSON');
    } catch {
      setError('无法访问剪贴板，请从下载文件中复制 JSON。');
    } finally {
      setProgress('');
    }
  }

  async function readFile(file: File) {
    begin('正在读取文件…');
    try {
      setDraft(await file.text());
    } catch {
      setError('文件读取失败，请重新选择或粘贴 JSON。');
    } finally {
      setProgress('');
    }
  }

  async function preview() {
    begin('正在预览…');
    try {
      const patch = parsePatch(json);
      if (!patch) {
        setError('请使用包含 schemaVersion 1 和 items 数组的输入格式 JSON。');
        return;
      }
      setRows(await previewFormats(patch));
    } catch (error) {
      setError(
        error instanceof SyntaxError
          ? 'JSON 语法错误，请检查后重试。'
          : error instanceof ApiClientError
            ? error.message
            : '预览失败，请检查网络后重试。',
      );
    } finally {
      setProgress('');
    }
  }

  return (
    <InputFormatsDialog
      {...actions}
      titleId="input-formats-patch-title"
      title="导入/导出输入格式 JSON"
      busy={busy}
      rows={rows}
      onEdit={() => setRows(null)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={formatButton}
          disabled={busy}
          onClick={() => void exportJson()}
        >
          导出 JSON
        </button>
        {exported && (
          <button
            type="button"
            className={formatButton}
            disabled={busy}
            onClick={() => void copyJson()}
          >
            复制导出的 JSON
          </button>
        )}
        <input
          type="file"
          accept=".json,application/json"
          aria-label="选择输入格式 JSON 文件"
          disabled={busy}
          className="min-w-0 text-slate-600 file:mr-2 file:cursor-pointer file:rounded-md file:border file:border-slate-300 file:px-3 file:py-1.5 file:font-medium"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void readFile(file);
          }}
        />
      </div>
      <textarea
        aria-label="输入格式 JSON"
        placeholder="粘贴输入格式 JSON，或选择本地 .json 文件"
        rows={12}
        value={json}
        readOnly={busy}
        onChange={(event) => {
          setDraft(event.target.value);
          setError('');
          setMessage('');
        }}
        className="w-full rounded-md border border-slate-300 bg-slate-50 p-3 font-mono text-slate-800 focus:border-indigo-500"
      />
      <footer className="flex items-center justify-between gap-3">
        {error ? (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        ) : (
          <p role="status" className="text-slate-600">
            {progress || message}
          </p>
        )}
        <button
          type="button"
          disabled={busy || !json.trim()}
          onClick={() => void preview()}
          className="shrink-0 rounded-md bg-indigo-600 px-3.5 py-1.5 font-medium text-white hover:bg-indigo-700 enabled:cursor-pointer disabled:opacity-50"
        >
          预览差异
        </button>
      </footer>
    </InputFormatsDialog>
  );
}
