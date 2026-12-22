'use client';

import { useContext } from 'react';

import DuplicatesReview from '@/components/dashboard/DuplicatesReview';
import Table from '@/components/Table';
import { SheetContext } from '@/contexts/useSheetContext';

/** The record list, or the duplicates review when that filter is on. */
export default function RecordsView() {
  const { filter, isLoading } = useContext(SheetContext);
  return filter.status === 'duplicates' && !isLoading ? <DuplicatesReview /> : <Table />;
}
