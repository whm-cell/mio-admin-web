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

function cloneMatrix(matrix: ResolutionSizeMap): ResolutionSizeMap {
  const next: ResolutionSizeMap = {};
  for (const [tier, row] of Object.entries(matrix)) {
    next[tier] = { ...row };
  }
  return next;
}

function mergeMatrix(base: ResolutionSizeMap, overlay: ResolutionSizeMap): ResolutionSizeMap {
  const next = cloneMatrix(base);
  for (const [tier, row] of Object.entries(overlay)) {
    next[tier] = { ...(next[tier] ?? {}), ...row };
  }
  return next;
}

function omitMatrixTier(matrix: ResolutionSizeMap, tier: string): ResolutionSizeMap {
  const next: ResolutionSizeMap = {};
  for (const [key, row] of Object.entries(matrix)) {
    if (key !== tier) next[key] = { ...row };
  }
  return next;
}

function omitMatrixRatio(matrix: ResolutionSizeMap, ratio: string): ResolutionSizeMap {
  const next: ResolutionSizeMap = {};
  for (const [tier, row] of Object.entries(matrix)) {
    const filtered = { ...row };
    delete filtered[ratio];
    if (Object.keys(filtered).length > 0) next[tier] = filtered;
  }
  return next;
}

interface MatrixPixelDetailsProps {
  open: boolean;
  matrix: ResolutionSizeMap;
  activeTiers: string[];
  activeRatios: string[];
  newTierInput: string;
  newRatioInput: string;
  onToggleOpen: (open: boolean) => void;
  onNewTierInputChange: (value: string) => void;
  onNewRatioInputChange: (value: string) => void;
  onAddTier: () => void;
  onAddRatio: () => void;
  onRemoveTier: (tier: string) => void;
  onRemoveRatio: (ratio: string) => void;
  onCellChange: (tier: string, ratio: string, value: string) => void;
}

function MatrixPixelDetails({
  open,
  matrix,
  activeTiers,
  activeRatios,
  newTierInput,
  newRatioInput,
  onToggleOpen,
  onNewTierInputChange,
  onNewRatioInputChange,
  onAddTier,
  onAddRatio,
  onRemoveTier,
  onRemoveRatio,
  onCellChange,
}: MatrixPixelDetailsProps) {
  const showTable = activeTiers.length > 0 && activeRatios.length > 0;
  return (
    <details
      open={open}
      onToggle={(e) => onToggleOpen(e.currentTarget.open)}
      className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2"
    >
      <summary className="cursor-pointer select-none flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
        <span>像素明细与自定义档位</span>
        <span className="text-slate-400 font-normal">展开微调 WxH 或新增档位/比例</span>
      </summary>

      <div className="space-y-3 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              aria-label="新增分辨率档位"
              value={newTierInput}
              onChange={(e) => onNewTierInputChange(e.target.value)}
              placeholder="新增档位如 1.5K / 4K"
              className="w-36 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={onAddTier}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] cursor-pointer"
            >
              <Plus className="h-3 w-3" /> 档位
            </button>
          </div>
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              aria-label="新增矩阵画幅比例"
              value={newRatioInput}
              onChange={(e) => onNewRatioInputChange(e.target.value)}
              placeholder="新增比例如 21:9"
              className="w-32 px-2 py-1 rounded border border-slate-300 bg-white font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={onAddRatio}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] cursor-pointer"
            >
              <Plus className="h-3 w-3" /> 比例
            </button>
          </div>
        </div>

        {!showTable ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-white py-4 text-center text-[11px] text-slate-400">
            请先新增至少 1 个分辨率档位与 1 个画幅比例并填入像素尺寸（如 2560x1440）
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="py-1.5 px-2 text-left font-medium text-slate-600 whitespace-nowrap">
                    档位 \ 比例
                  </th>
                  {activeRatios.map((ratio) => (
                    <th
                      key={ratio}
                      className="py-1.5 px-1.5 text-left font-mono font-medium text-slate-700 whitespace-nowrap"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>{ratio}</span>
                        <button
                          type="button"
                          aria-label={`移除比例 ${ratio}`}
                          onClick={() => onRemoveRatio(ratio)}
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
                {activeTiers.map((tier) => (
                  <tr key={tier}>
                    <td className="py-1.5 px-2 font-mono font-semibold text-slate-800 whitespace-nowrap bg-slate-50/50">
                      <div className="flex items-center justify-between gap-1.5">
                        <span>{tier}</span>
                        <button
                          type="button"
                          aria-label={`移除档位 ${tier}`}
                          onClick={() => onRemoveTier(tier)}
                          className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                    {activeRatios.map((ratio) => (
                      <td key={ratio} className="py-1 px-1">
                        <input
                          type="text"
                          aria-label={`像素 ${tier} ${ratio}`}
                          value={matrix[tier]?.[ratio] ?? ''}
                          onChange={(e) => onCellChange(tier, ratio, e.target.value)}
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
    </details>
  );
}

export function ImageResolutionMatrixEditor({
  matrix,
  onChange,
}: ImageResolutionMatrixEditorProps) {
  const [newTierInput, setNewTierInput] = useState('');
  const [newRatioInput, setNewRatioInput] = useState('');
  const [draftTiers, setDraftTiers] = useState<string[]>([]);
  const [draftRatios, setDraftRatios] = useState<string[]>([]);
  const [inactiveTiers, setInactiveTiers] = useState<string[]>([]);
  const [inactiveRatios, setInactiveRatios] = useState<string[]>([]);
  const [remembered, setRemembered] = useState<ResolutionSizeMap>({});
  const [detailsOpen, setDetailsOpen] = useState(() => Object.keys(matrix).length === 0);

  const activeTiers = [...new Set([...Object.keys(matrix), ...draftTiers])];
  const activeRatios = collectMatrixRatios(matrix, draftRatios);
  const allTierChips = [...new Set([...activeTiers, ...inactiveTiers])];
  const allRatioChips = [...new Set([...activeRatios, ...inactiveRatios])];

  const updateCell = (tier: string, ratio: string, raw: string) => {
    const pixel = raw.trim();
    const next = cloneMatrix(matrix);
    if (pixel) {
      next[tier] = { ...(next[tier] ?? {}), [ratio]: pixel };
      setDraftTiers((prev) => prev.filter((item) => item !== tier));
      setDraftRatios((prev) => prev.filter((item) => item !== ratio));
      setInactiveTiers((prev) => prev.filter((item) => item !== tier));
      setInactiveRatios((prev) => prev.filter((item) => item !== ratio));
    } else if (next[tier]) {
      delete next[tier][ratio];
      if (Object.keys(next[tier]).length === 0) {
        delete next[tier];
        setDraftTiers((prev) => (prev.includes(tier) ? prev : [...prev, tier]));
      }
    }
    onChange(next);
  };

  const toggleTierChip = (tier: string) => {
    if (activeTiers.includes(tier)) {
      setRemembered((prev) => mergeMatrix(prev, matrix));
      setDraftTiers((prev) => prev.filter((item) => item !== tier));
      setInactiveTiers((prev) => (prev.includes(tier) ? prev : [...prev, tier]));
      if (Object.hasOwn(matrix, tier)) onChange(omitMatrixTier(matrix, tier));
      return;
    }

    setInactiveTiers((prev) => prev.filter((item) => item !== tier));
    const savedRow = remembered[tier] ?? {};
    const targetRatios =
      activeRatios.length > 0
        ? activeRatios
        : Object.keys(savedRow).filter((ratio) => !inactiveRatios.includes(ratio));
    const restored: Record<string, string> = {};
    for (const ratio of targetRatios) {
      const pixel = savedRow[ratio];
      if (pixel) restored[ratio] = pixel;
    }
    if (Object.keys(restored).length > 0) {
      const next = cloneMatrix(matrix);
      next[tier] = restored;
      onChange(next);
    } else {
      setDraftTiers((prev) => (prev.includes(tier) ? prev : [...prev, tier]));
      setDetailsOpen(true);
    }
  };

  const toggleRatioChip = (ratio: string) => {
    if (activeRatios.includes(ratio)) {
      setRemembered((prev) => mergeMatrix(prev, matrix));
      setDraftRatios((prev) => prev.filter((item) => item !== ratio));
      setInactiveRatios((prev) => (prev.includes(ratio) ? prev : [...prev, ratio]));
      onChange(omitMatrixRatio(matrix, ratio));
      return;
    }

    setInactiveRatios((prev) => prev.filter((item) => item !== ratio));
    const candidateTiers =
      activeTiers.length > 0
        ? activeTiers
        : Object.keys(remembered).filter((tier) => !inactiveTiers.includes(tier));
    const next = cloneMatrix(matrix);
    let restoredCount = 0;
    for (const tier of candidateTiers) {
      const pixel = remembered[tier]?.[ratio];
      if (pixel) {
        next[tier] = { ...(next[tier] ?? {}), [ratio]: pixel };
        restoredCount += 1;
      }
    }
    if (restoredCount > 0) {
      onChange(next);
    } else {
      setDraftRatios((prev) => (prev.includes(ratio) ? prev : [...prev, ratio]));
      setDetailsOpen(true);
    }
  };

  const addTier = () => {
    const tier = newTierInput.trim();
    if (!tier || tier === 'auto' || activeTiers.includes(tier)) return;
    setInactiveTiers((prev) => prev.filter((item) => item !== tier));
    setDraftTiers((prev) => [...prev, tier]);
    setNewTierInput('');
    setDetailsOpen(true);
  };

  const removeTier = (tier: string) => {
    setDraftTiers((prev) => prev.filter((item) => item !== tier));
    setInactiveTiers((prev) => prev.filter((item) => item !== tier));
    setRemembered((prev) => omitMatrixTier(prev, tier));
    if (Object.hasOwn(matrix, tier)) onChange(omitMatrixTier(matrix, tier));
  };

  const addRatio = () => {
    const ratio = newRatioInput.trim();
    if (!ratio || activeRatios.includes(ratio)) return;
    setInactiveRatios((prev) => prev.filter((item) => item !== ratio));
    setDraftRatios((prev) => [...prev, ratio]);
    setNewRatioInput('');
    setDetailsOpen(true);
  };

  const removeRatio = (ratio: string) => {
    setDraftRatios((prev) => prev.filter((item) => item !== ratio));
    setInactiveRatios((prev) => prev.filter((item) => item !== ratio));
    setRemembered((prev) => omitMatrixRatio(prev, ratio));
    onChange(omitMatrixRatio(matrix, ratio));
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-slate-800">分辨率档位 × 画幅比例像素矩阵</div>
        <span className="text-[11px] text-slate-500 tabular-nums">
          已启用 {Object.keys(matrix).length} 档 × {collectMatrixRatios(matrix).length} 比例
        </span>
      </div>

      {allTierChips.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-600">分辨率档位</div>
          <div className="flex flex-wrap gap-1.5">
            {allTierChips.map((tier) => {
              const active = activeTiers.includes(tier);
              return (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={active}
                  aria-label={`切换档位 ${tier}`}
                  onClick={() => toggleTierChip(tier)}
                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-500 border-dashed border-slate-300 hover:border-slate-400'
                  }`}
                >
                  {tier}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {allRatioChips.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-600">画幅比例</div>
          <div className="flex flex-wrap gap-1.5">
            {allRatioChips.map((ratio) => {
              const active = activeRatios.includes(ratio);
              return (
                <button
                  key={ratio}
                  type="button"
                  aria-pressed={active}
                  aria-label={`切换比例 ${ratio}`}
                  onClick={() => toggleRatioChip(ratio)}
                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] border transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-500 border-dashed border-slate-300 hover:border-slate-400'
                  }`}
                >
                  {ratio}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <MatrixPixelDetails
        open={detailsOpen}
        matrix={matrix}
        activeTiers={activeTiers}
        activeRatios={activeRatios}
        newTierInput={newTierInput}
        newRatioInput={newRatioInput}
        onToggleOpen={setDetailsOpen}
        onNewTierInputChange={setNewTierInput}
        onNewRatioInputChange={setNewRatioInput}
        onAddTier={addTier}
        onAddRatio={addRatio}
        onRemoveTier={removeTier}
        onRemoveRatio={removeRatio}
        onCellChange={updateCell}
      />
    </div>
  );
}
