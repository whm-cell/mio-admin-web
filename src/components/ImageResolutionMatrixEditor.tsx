import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

export type ResolutionSizeMap = Record<string, Record<string, string>>;

interface ImageResolutionMatrixEditorProps {
  matrix: ResolutionSizeMap;
  onChange: (nextMatrix: ResolutionSizeMap) => void;
}

export function readResolutionMatrix(paramSpec: Record<string, unknown>): ResolutionSizeMap | null {
  const raw = paramSpec.resolutionSizeMap;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const matrix: ResolutionSizeMap = {};
  for (const [tier, ratios] of Object.entries(raw)) {
    if (ratios && typeof ratios === 'object' && !Array.isArray(ratios)) {
      matrix[tier] = Object.fromEntries(
        Object.entries(ratios).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      );
    }
  }
  return matrix;
}

function collectMatrixRatios(matrix: ResolutionSizeMap, extraRatios: string[] = []): string[] {
  const seen = new Set<string>();
  for (const ratios of Object.values(matrix)) {
    for (const ratio of Object.keys(ratios)) seen.add(ratio);
  }
  for (const ratio of extraRatios) seen.add(ratio);
  return [...seen];
}

export function deriveMatrixBounds(matrix: ResolutionSizeMap) {
  return {
    allowedSizes: Object.keys(matrix),
    allowedAspectRatios: collectMatrixRatios(matrix),
  };
}

export function ImageResolutionMatrixEditor({
  matrix,
  onChange,
}: ImageResolutionMatrixEditorProps) {
  const [newTierInput, setNewTierInput] = useState('');
  const [newRatioInput, setNewRatioInput] = useState('');
  const [draftTiers, setDraftTiers] = useState<string[]>([]);
  const [draftRatios, setDraftRatios] = useState<string[]>([]);

  const tiers = [...new Set([...Object.keys(matrix), ...draftTiers])];
  const ratios = collectMatrixRatios(matrix, draftRatios);

  const updateCell = (tier: string, ratio: string, raw: string) => {
    const pixel = raw.trim();
    const next: ResolutionSizeMap = {};
    for (const [key, row] of Object.entries(matrix)) {
      next[key] = { ...row };
    }
    if (pixel) {
      next[tier] = { ...(next[tier] ?? {}), [ratio]: pixel };
      setDraftTiers((prev) => prev.filter((item) => item !== tier));
      setDraftRatios((prev) => prev.filter((item) => item !== ratio));
    } else if (next[tier]) {
      delete next[tier][ratio];
      if (Object.keys(next[tier]).length === 0) {
        delete next[tier];
        setDraftTiers((prev) => (prev.includes(tier) ? prev : [...prev, tier]));
      }
    }
    onChange(next);
  };

  const addTier = () => {
    const tier = newTierInput.trim();
    if (!tier || tier === 'auto' || tiers.includes(tier)) return;
    setDraftTiers((prev) => [...prev, tier]);
    setNewTierInput('');
  };

  const removeTier = (tier: string) => {
    setDraftTiers((prev) => prev.filter((item) => item !== tier));
    if (!Object.hasOwn(matrix, tier)) return;
    const next: ResolutionSizeMap = {};
    for (const [key, row] of Object.entries(matrix)) {
      if (key !== tier) next[key] = { ...row };
    }
    onChange(next);
  };

  const addRatio = () => {
    const ratio = newRatioInput.trim();
    if (!ratio || ratios.includes(ratio)) return;
    setDraftRatios((prev) => [...prev, ratio]);
    setNewRatioInput('');
  };

  const removeRatio = (ratio: string) => {
    setDraftRatios((prev) => prev.filter((item) => item !== ratio));
    const next: ResolutionSizeMap = {};
    for (const [tier, row] of Object.entries(matrix)) {
      const filtered = { ...row };
      delete filtered[ratio];
      if (Object.keys(filtered).length > 0) next[tier] = filtered;
    }
    onChange(next);
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
      <div>
        <div className="font-medium text-slate-800">分辨率档位 × 画幅比例像素矩阵</div>
        <p className="text-[11px] text-slate-500">留空的组合不可选。</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1">
          <input
            type="text"
            aria-label="新增分辨率档位"
            value={newTierInput}
            onChange={(e) => setNewTierInput(e.target.value)}
            placeholder="新增档位如 1.5K / 4K"
            className="w-36 px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={addTier}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] cursor-pointer"
          >
            <Plus className="h-3 w-3" /> 档位
          </button>
        </div>
        <div className="inline-flex items-center gap-1">
          <input
            type="text"
            aria-label="新增矩阵画幅比例"
            value={newRatioInput}
            onChange={(e) => setNewRatioInput(e.target.value)}
            placeholder="新增比例如 21:9"
            className="w-32 px-2 py-1 rounded border border-slate-300 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={addRatio}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] cursor-pointer"
          >
            <Plus className="h-3 w-3" /> 比例
          </button>
        </div>
      </div>

      {tiers.length === 0 || ratios.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-4 text-center text-[11px] text-slate-400">
          请先新增至少 1 个分辨率档位与 1 个画幅比例并填入像素尺寸（如 2560x1440）
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="py-1.5 px-2 text-left font-medium text-slate-600 whitespace-nowrap">
                  档位 \ 比例
                </th>
                {ratios.map((ratio) => (
                  <th
                    key={ratio}
                    className="py-1.5 px-1.5 text-left font-mono font-medium text-slate-700 whitespace-nowrap"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>{ratio}</span>
                      <button
                        type="button"
                        aria-label={`移除比例 ${ratio}`}
                        onClick={() => removeRatio(ratio)}
                        className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tiers.map((tier) => (
                <tr key={tier}>
                  <td className="py-1.5 px-2 font-mono font-semibold text-slate-800 whitespace-nowrap bg-slate-50/50">
                    <div className="flex items-center justify-between gap-1.5">
                      <span>{tier}</span>
                      <button
                        type="button"
                        aria-label={`移除档位 ${tier}`}
                        onClick={() => removeTier(tier)}
                        className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                  {ratios.map((ratio) => (
                    <td key={ratio} className="py-1 px-1">
                      <input
                        type="text"
                        aria-label={`像素 ${tier} ${ratio}`}
                        value={matrix[tier]?.[ratio] ?? ''}
                        onChange={(e) => updateCell(tier, ratio, e.target.value)}
                        placeholder="WxH"
                        className="w-24 px-1.5 py-1 rounded border border-slate-200 focus:border-indigo-500 font-mono text-[11px] outline-none"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
