import { useState } from 'react';
import type { AdminModelItem } from '../types';
import { BatchRoutesJsonModal } from './BatchRoutesJsonModal';
import { InputFormatsPatchModal } from './InputFormatsPatchModal';
import { CatalogMenu } from './PlatformDefaultsCard';

interface Props {
  allModels: AdminModelItem[];
  loading: boolean;
  fullCatalogError: string | null;
  onPublished: (message: string) => void;
}

export function ModelJsonMenu({ allModels, loading, fullCatalogError, onPublished }: Props) {
  const [open, setOpen] = useState<'routes' | 'formats' | null>(null);
  const actions = {
    onClose: () => setOpen(null),
    onPublished: (message: string) => {
      setOpen(null);
      onPublished(message);
    },
  };
  return (
    <>
      <CatalogMenu
        label="更多操作"
        items={[
          { label: '批量导入/导出路由 JSON', onSelect: () => setOpen('routes') },
          { label: '导入/导出输入格式 JSON', onSelect: () => setOpen('formats') },
        ]}
      />
      {open === 'routes' && (
        <BatchRoutesJsonModal
          fullItems={allModels}
          fullCatalogPending={loading}
          fullCatalogError={fullCatalogError}
          {...actions}
        />
      )}
      {open === 'formats' && <InputFormatsPatchModal {...actions} />}
    </>
  );
}
