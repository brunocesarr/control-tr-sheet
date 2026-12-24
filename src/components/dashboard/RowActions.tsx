'use client';

import { useContext } from 'react';
import { MdDeleteOutline, MdEdit, MdHistory } from 'react-icons/md';

import ActionMenu, { type ActionMenuItem } from '@/components/ui/ActionMenu';
import { AuthContext } from '@/contexts/useAuthContext';
import type { SheetRowData } from '@/interfaces/tr-sheet';

interface RowActionsProps {
  row: SheetRowData;
  disabled: boolean;
  onEdit: () => void;
  onHistory: () => void;
  onDelete: () => void;
}

/**
 * The "⋯" menu of one record, shared by the table row and the phone card.
 * Editing and deleting are admin-only (the API refuses them for operators
 * anyway); everyone who sees the list sees the history.
 */
export default function RowActions({
  row,
  disabled,
  onEdit,
  onHistory,
  onDelete,
}: RowActionsProps) {
  const { isAdmin } = useContext(AuthContext);

  const items: ActionMenuItem[] = [];
  if (isAdmin) {
    items.push({
      key: 'edit',
      label: 'Editar',
      description: 'Nome, CPF/CNPJ, CIB e imóvel',
      icon: MdEdit,
      onSelect: onEdit,
      disabled,
    });
  }
  items.push({
    key: 'history',
    label: 'Histórico',
    description: 'Quem mudou o quê neste registro',
    icon: MdHistory,
    onSelect: onHistory,
  });
  if (isAdmin) {
    items.push({
      key: 'delete',
      label: 'Excluir',
      description: 'Vai para a lixeira por 30 dias',
      icon: MdDeleteOutline,
      tone: 'danger',
      onSelect: onDelete,
      disabled,
    });
  }

  return (
    <ActionMenu variant="ghost" label={`Ações para ${row.name || 'registro'}`} items={items} />
  );
}
