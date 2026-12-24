'use client';

import { MdDeleteOutline, MdEdit, MdHistory } from 'react-icons/md';

import ActionMenu from '@/components/ui/ActionMenu';
import type { SheetRowData } from '@/interfaces/tr-sheet';

interface RowActionsProps {
  row: SheetRowData;
  disabled: boolean;
  onEdit: () => void;
  onHistory: () => void;
  onDelete: () => void;
}

/** The "⋯" menu of one record, shared by the table row and the phone card. */
export default function RowActions({
  row,
  disabled,
  onEdit,
  onHistory,
  onDelete,
}: RowActionsProps) {
  return (
    <ActionMenu
      variant="ghost"
      label={`Ações para ${row.name || 'registro'}`}
      items={[
        {
          key: 'edit',
          label: 'Editar',
          description: 'Nome, CPF/CNPJ, CIB e imóvel',
          icon: MdEdit,
          onSelect: onEdit,
          disabled,
        },
        {
          key: 'history',
          label: 'Histórico',
          description: 'Quem mudou o quê neste registro',
          icon: MdHistory,
          onSelect: onHistory,
        },
        {
          key: 'delete',
          label: 'Excluir',
          description: 'Apaga a linha da planilha',
          icon: MdDeleteOutline,
          tone: 'danger',
          onSelect: onDelete,
          disabled,
        },
      ]}
    />
  );
}
