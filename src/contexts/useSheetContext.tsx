'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { toast } from 'react-toastify';

import { buildDashboardSearch, parseDashboardQuery } from '@/helpers/dashboard-url';
import { findDuplicateGroups, type DuplicateGroup } from '@/helpers/duplicates';
import { computeDeliveryPace, todayIso, type DeliveryPace } from '@/helpers/delivery-pace';
import {
  buildProducerIndex,
  findFocusedProducer,
  producerKey,
  type ProducerSummary,
} from '@/helpers/producers';
import { normaliseObservation } from '@/helpers/sheet-observations';
import {
  DEFAULT_SORT,
  nextSortState,
  sortRows,
  type SortKey,
  type SortState,
} from '@/helpers/sheet-sort';
import { formatDocument, normaliseText, onlyAlphanumeric } from '@/helpers/utils';
import { normaliseDocument } from '@/helpers/validators';
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  usePersistedPageSize,
} from '@/hooks/usePersistedPageSize';
import { showUndoToast } from '@/components/ui/UndoToast';
import type { SheetRowData } from '@/interfaces/tr-sheet';
import type { RecordFieldsInput, RowRef } from '@/repositories/sheet.repository';
import {
  addRecord,
  editRecordFields,
  getManagerTable,
  removeRecord,
  setAllRowsStatus,
  setRowObservations,
  setRowStatus,
  setSelectedRowsStatus,
} from '@/services/sheet.service';

/** 'invalid-document' surfaces rows whose CPF/CNPJ check digits fail. */
/** 'duplicates': same CPF/CNPJ and CIB in more than one row (helpers/duplicates). */
export type StatusFilter = 'all' | 'done' | 'pending' | 'invalid-document' | 'duplicates';

export { PAGE_SIZE_OPTIONS, DEFAULT_PAGE_SIZE };

export interface SheetFilter {
  /** The keyword the current results were computed for (deferred). */
  keyword: string;
  status: StatusFilter;
  pageSize: number;
}

export interface SheetStats {
  total: number;
  done: number;
  pending: number;
  /** Rows whose CPF or CNPJ fails check-digit validation. */
  invalidDocument: number;
  /** 0–100, rounded. */
  completion: number;
}

export const SHEET_QUERY_KEY = ['manager-sheet'] as const;

export interface SheetContextValue {
  isLoading: boolean;
  isFetching: boolean;
  /** Any write in flight (single row, observations or bulk). */
  isMutating: boolean;
  /** A bulk write is in flight: every row is about to change. */
  isBulkMutating: boolean;
  /** STATUS cell refs with a single-row write (status or observations) in flight. */
  pendingRanges: ReadonlySet<string>;
  error: Error | null;
  /** Epoch ms of the last successful fetch. */
  dataUpdatedAt: number;

  response: SheetRowData[];
  totalRows: number;
  stats: SheetStats;
  /**
   * Season pace from the DATA ENTREGA column; null when the sheet has no
   * dated deliveries (column missing or not used yet).
   */
  deliveryPace: DeliveryPace | null;
  /** Records present in more than one row, over the full dataset. */
  duplicateGroups: DuplicateGroup<SheetRowData>[];
  /**
   * ISO delivery date of every delivered record that carries one; null when
   * the sheet does not track dates (no DATA ENTREGA column, or never used).
   */
  deliveryDates: string[] | null;
  /** Producers with the most pending properties (top 5, most first). */
  pendingProducers: ProducerSummary[];

  filter: SheetFilter;
  /** True while results still reflect an older keyword than the one typed. */
  isFiltering: boolean;
  setStatusFilter: (status: StatusFilter) => void;
  setPageSize: (pageSize: number) => void;
  resetFilter: () => void;
  hasActiveFilter: boolean;

  sort: SortState;
  toggleSort: (key: SortKey) => void;

  page: number;
  setPage: (page: number) => void;
  totalPages: number;
  paginatedRows: SheetRowData[];

  /** Producer (CPF/CNPJ) of a row, when they have more than one property. */
  producerOf: (row: SheetRowData) => ProducerSummary | null;
  /** The producer the search is pinned to (see focusProducer), if any. */
  focusedProducer: ProducerSummary | null;
  /** Filters the list down to every property of this row's producer. */
  focusProducer: (row: Pick<SheetRowData, 'cpf'>) => void;

  selectedRanges: ReadonlySet<string>;
  selectedRows: SheetRowData[];
  /** Adds these rows to the selection (keeps what was already selected). */
  selectRanges: (cellRanges: readonly string[]) => void;
  toggleRowSelection: (cellRange: string) => void;
  toggleSelectAllOnPage: () => void;
  clearSelection: () => void;
  /** Every row on the current page is selected. */
  isPageFullySelected: boolean;

  updateStatus: (row: SheetRowData) => Promise<void>;
  updateAllToNoDeliveryStatus: () => Promise<void>;
  updateSelectedStatus: (hasDone: boolean) => Promise<void>;
  /**
   * Writes the OBSERVAÇÕES cell for `row`. Pass '' to clear it.
   *
   * Rejects on failure so the calling modal can render the error inline and
   * stay open with the user's text intact.
   */
  updateObservations: (row: SheetRowData, observations: string) => Promise<void>;
  /**
   * Deletes the record's row, then offers "Desfazer" (adds it back at the end
   * of the sheet). Rejects on failure so the confirmation can show why.
   */
  deleteRecord: (row: SheetRowData) => Promise<void>;
  /**
   * Corrects CPF/CNPJ, name, CIB and property, then offers "Desfazer".
   * Rejects on failure so the form can stay open with the error.
   */
  editRecord: (row: SheetRowData, fields: RecordFieldsInput) => Promise<void>;
  refetch: () => void;
}

export const SheetContext = createContext<SheetContextValue>({} as SheetContextValue);

/**
 * The text exactly as typed, updated on every keystroke.
 *
 * Kept out of SheetContext on purpose: only the search input needs it at
 * keystroke speed. Everything else reads `filter.keyword`, the deferred copy,
 * so the table, cards and stats do not re-render on each key press. Before the
 * split, `filter` changed identity on every keystroke and re-rendered every
 * consumer urgently, even though useDeferredValue kept the rows unchanged.
 */
export interface SheetSearchValue {
  keyword: string;
  setKeyword: (keyword: string) => void;
}

export const SheetSearchContext = createContext<SheetSearchValue>({
  keyword: '',
  setKeyword: () => {},
});

const subscribeNever = () => () => {};

export default function SheetProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [pageSize, setPageSize] = usePersistedPageSize();
  const [requestedPage, setRequestedPage] = useState(1);
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [selectedRanges, setSelectedRanges] = useState<ReadonlySet<string>>(() => new Set());

  const [pendingRanges, setPendingRanges] = useState<ReadonlySet<string>>(() => new Set());

  const markPending = useCallback((cellRange: string, pending: boolean) => {
    setPendingRanges((current) => {
      const next = new Set(current);
      if (pending) next.add(cellRange);
      else next.delete(cellRange);
      return next;
    });
  }, []);

  /**
   * Re-filtering runs at low priority on the deferred keyword, so typing stays
   * responsive. See SheetSearchContext for why the raw keyword lives apart.
   */
  const deferredKeyword = useDeferredValue(keyword);
  const isFiltering = keyword !== deferredKeyword;

  const filter = useMemo<SheetFilter>(
    () => ({ keyword: deferredKeyword, status, pageSize }),
    [deferredKeyword, status, pageSize]
  );

  /**
   * How the next URL update is recorded (see "URL sync" below): typing only
   * replaces the address, while filter, page and producer changes add a
   * history entry so the back button undoes them.
   */
  const historyMode = useRef<'push' | 'replace'>('replace');

  const updateKeyword = useCallback((next: string) => {
    setKeyword(next);
    setRequestedPage(1);
  }, []);

  const setStatusFilter = useCallback((next: StatusFilter) => {
    historyMode.current = 'push';
    setStatus(next);
    setRequestedPage(1);
  }, []);

  const changePageSize = useCallback(
    (next: number) => {
      setPageSize(next);
      setRequestedPage(1);
    },
    [setPageSize]
  );

  const searchValue = useMemo<SheetSearchValue>(
    () => ({ keyword, setKeyword: updateKeyword }),
    [keyword, updateKeyword]
  );

  const resetFilter = useCallback(() => {
    historyMode.current = 'push';
    setKeyword('');
    setStatus('all');
    setRequestedPage(1);
  }, []);

  const {
    data = [],
    isLoading,
    isFetching,
    error,
    dataUpdatedAt,
    refetch,
  } = useQuery<SheetRowData[], Error>({
    queryKey: SHEET_QUERY_KEY,
    queryFn: getManagerTable,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  /**
   * Normalised search fields, built once per fetch instead of five
   * normalize('NFD') passes per row on every keystroke. Name, property and
   * observations are joined with a newline, which a typed needle never
   * contains, so a match can never span two fields.
   */
  const searchIndex = useMemo(
    () =>
      data.map((row) => ({
        row,
        text: [
          normaliseText(row.name),
          normaliseText(row.imovelRural),
          normaliseText(row.observations),
        ].join('\n'),
        document: normaliseDocument(row.cpf),
        cib: onlyAlphanumeric(row.cib).toLowerCase(),
      })),
    [data]
  );

  // ── Producers ───────────────────────────────────────────────────────────
  /** Over the full dataset: "3 imóveis" must not shrink when filtering. */
  const producers = useMemo(() => buildProducerIndex(data), [data]);

  const producerOf = useCallback(
    (row: SheetRowData) => {
      const key = producerKey(row.cpf);
      const summary = key ? producers.get(key) : undefined;
      return summary && summary.total > 1 ? summary : null;
    },
    [producers]
  );

  const focusedProducer = useMemo(
    () => findFocusedProducer(producers, deferredKeyword),
    [producers, deferredKeyword]
  );

  const focusProducer = useCallback((row: Pick<SheetRowData, 'cpf'>) => {
    historyMode.current = 'push';
    setKeyword(formatDocument(row.cpf));
    setStatus('all');
    setRequestedPage(1);
  }, []);

  /** Whether the sheet carries delivery dates at all (optional column). */
  const tracksDeliveryDates = useMemo(() => data.some((row) => row.deliveredAt), [data]);

  /** Computed over the FULL dataset — stats must not shift when filtering. */
  const stats = useMemo<SheetStats>(() => {
    let done = 0;
    let invalidDocument = 0;

    for (const row of data) {
      if (row.hasDone) done += 1;
      if (!row.isDocumentValid) invalidDocument += 1;
    }

    return {
      total: data.length,
      done,
      pending: data.length - done,
      invalidDocument,
      completion: data.length === 0 ? 0 : Math.round((done / data.length) * 100),
    };
  }, [data]);

  const duplicateGroups = useMemo(() => findDuplicateGroups(data), [data]);
  const duplicateRanges = useMemo(
    () => new Set(duplicateGroups.flatMap((group) => group.rows.map((row) => row.cellRange))),
    [duplicateGroups]
  );

  const deliveryDates = useMemo(() => {
    if (!tracksDeliveryDates) return null;
    const dates: string[] = [];
    for (const row of data) if (row.hasDone && row.deliveredAt) dates.push(row.deliveredAt);
    return dates;
  }, [tracksDeliveryDates, data]);

  const deliveryPace = useMemo(
    () => (deliveryDates ? computeDeliveryPace(deliveryDates, stats.pending) : null),
    [deliveryDates, stats.pending]
  );

  const pendingProducers = useMemo(
    () =>
      [...producers.values()]
        .filter((producer) => producer.total > producer.done)
        .sort((a, b) => b.total - b.done - (a.total - a.done) || a.name.localeCompare(b.name))
        .slice(0, 5),
    [producers]
  );

  const filteredValues = useMemo(() => {
    const needle = normaliseText(deferredKeyword);
    const needleAlnum = onlyAlphanumeric(deferredKeyword).toLowerCase();
    /**
     * Documents are matched alphanumerically now. The previous onlyDigits()
     * stripped the letters out of an alphanumeric CNPJ on BOTH sides of the
     * comparison, so those rows were unfindable by document.
     */
    const needleDocument = normaliseDocument(deferredKeyword);

    const matching: SheetRowData[] = [];
    for (const entry of searchIndex) {
      const { row } = entry;
      if (status === 'done' && !row.hasDone) continue;
      if (status === 'pending' && row.hasDone) continue;
      if (status === 'invalid-document' && row.isDocumentValid) continue;
      if (status === 'duplicates' && !duplicateRanges.has(row.cellRange)) continue;

      if (
        !needle ||
        entry.text.includes(needle) ||
        (needleDocument.length > 0 && entry.document.includes(needleDocument)) ||
        (needleAlnum.length > 0 && entry.cib.includes(needleAlnum))
      ) {
        matching.push(row);
      }
    }

    return sortRows(matching, sort);
  }, [searchIndex, deferredKeyword, status, sort, duplicateRanges]);

  // ── Sort & Pagination ───────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(filteredValues.length / pageSize));

  /** Derived, not stored — an out-of-range page is unrepresentable. */
  const page = Math.min(requestedPage, totalPages);

  const setPage = useCallback((next: number) => {
    historyMode.current = 'push';
    setRequestedPage(Math.max(1, next));
  }, []);

  // ── URL sync ────────────────────────────────────────────────────────────
  /**
   * The filter lives in the address bar (?busca=…&status=…&pagina=…): links
   * can be shared and the back button steps through filters.
   *
   * State → URL only after the first read and once data is loaded (the page
   * is clamped to the real page count, which is unknown while loading).
   * URL → state on mount and on back/forward. Writing compares with the
   * current address first, so applying the URL never writes it back.
   */
  // The address only exists in the browser: null during SSR and hydration,
  // then the real query string (no subscription: back/forward is handled by
  // the popstate listener below).
  const initialSearch = useSyncExternalStore(
    subscribeNever,
    () => window.location.search,
    () => null
  );
  const [urlReady, setUrlReady] = useState(false);
  if (initialSearch !== null && !urlReady) {
    // Adjusting state from a value that just became available, once, during
    // render (React's recommended alternative to setState in an effect).
    const query = parseDashboardQuery(initialSearch);
    setUrlReady(true);
    setKeyword(query.keyword);
    setStatus(query.status);
    setRequestedPage(query.page);
  }

  useEffect(() => {
    const applyFromUrl = () => {
      const query = parseDashboardQuery(window.location.search);
      setKeyword(query.keyword);
      setStatus(query.status);
      setRequestedPage(query.page);
    };
    window.addEventListener('popstate', applyFromUrl);
    return () => window.removeEventListener('popstate', applyFromUrl);
  }, []);

  useEffect(() => {
    if (!urlReady || isLoading) return;
    const mode = historyMode.current;
    historyMode.current = 'replace';

    const search = buildDashboardSearch({ keyword, status, page }, window.location.search);
    if (search === window.location.search) return;
    const url = `${window.location.pathname}${search}${window.location.hash}`;
    // Next.js syncs native history calls with its router (null keeps its state).
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }, [urlReady, isLoading, keyword, status, page]);

  const toggleSort = useCallback((key: SortKey) => {
    setSort((current) => nextSortState(current, key));
    setRequestedPage(1);
  }, []);

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredValues.slice(start, start + pageSize);
  }, [filteredValues, page, pageSize]);

  // ── Selection ───────────────────────────────────────────────────────────
  const toggleRowSelection = useCallback((cellRange: string) => {
    setSelectedRanges((current) => {
      const next = new Set(current);
      if (!next.delete(cellRange)) next.add(cellRange);
      return next;
    });
  }, []);

  const isPageFullySelected =
    paginatedRows.length > 0 && paginatedRows.every((row) => selectedRanges.has(row.cellRange));

  const toggleSelectAllOnPage = useCallback(() => {
    setSelectedRanges((current) => {
      const next = new Set(current);
      const allSelected = paginatedRows.every((row) => next.has(row.cellRange));
      for (const row of paginatedRows) {
        if (allSelected) next.delete(row.cellRange);
        else next.add(row.cellRange);
      }
      return next;
    });
  }, [paginatedRows]);

  const clearSelection = useCallback(() => setSelectedRanges(new Set()), []);

  const selectRanges = useCallback((cellRanges: readonly string[]) => {
    setSelectedRanges((current) => new Set([...current, ...cellRanges]));
  }, []);

  // ── Mutations ───────────────────────────────────────────────────────────
  /** Rewrites one cached row in place. */
  const patchRow = useCallback(
    (cellRange: string, patch: Partial<SheetRowData>) => {
      queryClient.setQueryData<SheetRowData[]>(SHEET_QUERY_KEY, (current = []) =>
        current.map((item) => (item.cellRange === cellRange ? { ...item, ...patch } : item))
      );
    },
    [queryClient]
  );

  // Destructured because the useMutation object is a new reference each render
  // (@tanstack/query/no-unstable-deps); mutateAsync and isPending are stable.
  const { mutateAsync: toggleStatus, isPending: isTogglePending } = useMutation({
    mutationFn: ({ row, hasDone }: { row: SheetRowData; hasDone: boolean }) =>
      setRowStatus(row, hasDone),
    onMutate: async ({ row, hasDone }) => {
      markPending(row.cellRange, true);
      await queryClient.cancelQueries({ queryKey: SHEET_QUERY_KEY });
      patchRow(row.cellRange, {
        hasDone,
        status: hasDone ? 'ENTREGUE' : 'NÃO ENTREGUE',
        // Mirrors the server: stamped on delivery, cleared on pending.
        ...(tracksDeliveryDates && { deliveredAt: hasDone ? todayIso() : undefined }),
      });
    },
    /**
     * Rolls back only this row. Restoring a whole-list snapshot (as before)
     * would also undo other rows toggled while this request was in flight.
     * The refetch then reconciles with whatever the sheet really holds.
     */
    onError: (mutationError, { row }) => {
      patchRow(row.cellRange, {
        hasDone: row.hasDone,
        status: row.hasDone ? 'ENTREGUE' : 'NÃO ENTREGUE',
        deliveredAt: row.deliveredAt,
      });
      toast.error((mutationError as Error).message || 'Não foi possível atualizar o status.');
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
    },
    /*
     * No refetch on success. The optimistic row already equals what was
     * written, and reloading the full sheet after every click cost three
     * Google API calls per toggle against a 60 requests/minute quota. Fresh
     * data still arrives via staleTime, the sync button and bulk updates.
     */
    onSettled: (_data, _error, { row }) => markPending(row.cellRange, false),
  });

  const { mutateAsync: bulkUpdate, isPending: isBulkPending } = useMutation({
    mutationFn: ({ hasDone, rows }: { hasDone: boolean; rows: RowRef[] | null }) =>
      rows ? setSelectedRowsStatus(rows, hasDone) : setAllRowsStatus(hasDone),
    // Success messages live with the callers: a selection offers "Desfazer",
    // the season reset (confirmed by typing) does not.
    onSuccess: () => {
      setSelectedRanges(new Set());
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
    },
    onError: (mutationError) => {
      toast.error((mutationError as Error).message || 'Não foi possível atualizar os status.');
      // A 409 means the sheet's rows moved: reload so the selection is redone
      // against what is really there. Harmless for any other failure.
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
    },
  });

  /**
   * Observations write.
   *
   * `row.cellRange` is the STATUS cell (e.g. 'B7'); the server derives the
   * OBSERVAÇÕES target from the header row, so the column letter is never sent
   * from here. See google.repository.updateObservations.
   *
   * Deliberately NO toast.error: this one is driven from a modal that stays
   * open on failure and renders the message inline, right beside the user's
   * unsaved text. The rejection still propagates through mutateAsync.
   */
  const { mutateAsync: saveObservations, isPending: isObservationPending } = useMutation({
    mutationFn: ({ row, observations }: { row: SheetRowData; observations: string }) =>
      setRowObservations(row, observations),
    onMutate: async ({ row, observations }) => {
      markPending(row.cellRange, true);
      await queryClient.cancelQueries({ queryKey: SHEET_QUERY_KEY });

      // Mirror the server's normalisation so the optimistic value matches what
      // will actually be stored — otherwise the row flickers on reconcile.
      const next = normaliseObservation(observations);
      patchRow(row.cellRange, { observations: next === '' ? undefined : next });
    },
    onSuccess: ({ observations }, { row }) => {
      // Adopt exactly what the server stored; no full-sheet refetch needed.
      patchRow(row.cellRange, { observations: observations === '' ? undefined : observations });
    },
    onError: (_mutationError, { row }) => {
      patchRow(row.cellRange, { observations: row.observations });
      void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
    },
    onSettled: (_data, _error, { row }) => markPending(row.cellRange, false),
  });

  /**
   * One toggle, then a "Desfazer" toast. A modal on every tap would slow the
   * daily work down; undo keeps a mis-tap one tap from being reverted.
   * Failures are already reported by the mutation's onError.
   */
  const updateStatus = useCallback(
    async (row: SheetRowData) => {
      const hasDone = !row.hasDone;
      try {
        await toggleStatus({ row, hasDone });
      } catch {
        return;
      }
      showUndoToast(
        `${row.name || 'Registro'} marcado como ${hasDone ? 'entregue' : 'pendente'}.`,
        async () => {
          await toggleStatus({ row: { ...row, hasDone }, hasDone: row.hasDone });
          toast.info('Alteração desfeita.');
        }
      );
    },
    [toggleStatus]
  );

  const updateAllToNoDeliveryStatus = useCallback(async () => {
    const { updated } = await bulkUpdate({ hasDone: false, rows: null });
    toast.success(
      updated === 0
        ? 'Nenhum registro precisava ser alterado.'
        : `Temporada zerada: ${updated} registros marcados como pendentes.`
    );
  }, [bulkUpdate]);

  const updateSelectedStatus = useCallback(
    async (hasDone: boolean) => {
      if (selectedRanges.size === 0) return;
      // Rows, not just ranges: each carries the rowKey the user saw, so the
      // server can refuse the write if the sheet moved since.
      const {
        updated,
        skipped,
        changed = [],
      } = await bulkUpdate({
        hasDone,
        rows: data.filter((row) => selectedRanges.has(row.cellRange)),
      });

      if (updated === 0) {
        toast.info('Nenhum registro precisava ser alterado.');
        return;
      }

      const label = hasDone ? 'entregues' : 'pendentes';
      showUndoToast(
        `${updated} ${updated === 1 ? 'registro marcado' : 'registros marcados'} como ${label}` +
          (skipped > 0 ? ` (${skipped} já estavam).` : '.'),
        // Reverts exactly the rows this action changed, not the ones that
        // were already in the target state.
        async () => {
          await bulkUpdate({ hasDone: !hasDone, rows: changed });
          toast.info('Alteração desfeita.');
        }
      );
    },
    [bulkUpdate, selectedRanges, data]
  );

  /**
   * Saves, then offers "Desfazer" (restores the previous text). Removing a
   * note is confirmed in the modal before it gets here.
   */
  const updateObservations = useCallback(
    async (row: SheetRowData, observations: string) => {
      const { observations: stored } = await saveObservations({ row, observations });
      const previous = row.observations ?? '';

      showUndoToast(stored === '' ? 'Observação removida.' : 'Observação salva.', async () => {
        await saveObservations({ row: { ...row, observations: stored }, observations: previous });
        toast.info(previous ? 'Observação anterior restaurada.' : 'Observação desfeita.');
      });
    },
    [saveObservations]
  );

  const selectedRows = useMemo(
    () =>
      sortRows(
        data.filter((row) => selectedRanges.has(row.cellRange)),
        sort
      ),
    [data, selectedRanges, sort]
  );

  const hasActiveFilter = keyword !== '' || status !== 'all';

  const deleteRecord = useCallback(
    async (row: SheetRowData) => {
      markPending(row.cellRange, true);
      try {
        await removeRecord(row);
      } catch (deleteError) {
        // A 409 means the sheet moved: show fresh rows behind the dialog.
        void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
        throw deleteError;
      } finally {
        markPending(row.cellRange, false);
      }

      // Rows below moved up one: a selection kept by position would now
      // point at other records.
      clearSelection();
      await queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });

      showUndoToast(`${row.name || 'Registro'} excluído.`, async () => {
        try {
          const restored = await addRecord({
            cpf: row.cpf,
            name: row.name,
            cib: row.cib ?? '',
            imovelRural: row.imovelRural ?? '',
            observations: row.observations ?? '',
            hasDone: row.hasDone,
          });
          await queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: ['history'] });
          toast.info(
            `Registro restaurado no fim da planilha (linha ${restored.cellRange.replace(/^[A-Z]+/, '')}).`
          );
        } catch (restoreError) {
          toast.error(
            restoreError instanceof Error
              ? `Não foi possível restaurar: ${restoreError.message}`
              : 'Não foi possível restaurar o registro.'
          );
        }
      });
    },
    [clearSelection, markPending, queryClient]
  );

  const editRecord = useCallback(
    async (row: SheetRowData, fields: RecordFieldsInput) => {
      markPending(row.cellRange, true);
      let result: Awaited<ReturnType<typeof editRecordFields>>;
      try {
        result = await editRecordFields(row, fields);
      } catch (editError) {
        void queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
        throw editError;
      } finally {
        markPending(row.cellRange, false);
      }
      if (!result.changed) return;

      await queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['history'] });

      const previous: RecordFieldsInput = {
        cpf: row.cpf,
        name: row.name,
        cib: row.cib ?? '',
        imovelRural: row.imovelRural ?? '',
      };
      showUndoToast(`${fields.name || 'Registro'} atualizado.`, async () => {
        try {
          await editRecordFields({ cellRange: result.cellRange, rowKey: result.rowKey }, previous);
          await queryClient.invalidateQueries({ queryKey: SHEET_QUERY_KEY });
          void queryClient.invalidateQueries({ queryKey: ['history'] });
          toast.info('Alteração desfeita.');
        } catch (undoError) {
          toast.error(
            undoError instanceof Error
              ? `Não foi possível desfazer: ${undoError.message}`
              : 'Não foi possível desfazer.'
          );
        }
      });
    },
    [markPending, queryClient]
  );

  // ── Context Value & Provider ────────────────────────────────────────────
  const value = useMemo<SheetContextValue>(
    () => ({
      isLoading,
      isFetching,
      isMutating: isTogglePending || isBulkPending || isObservationPending,
      isBulkMutating: isBulkPending,
      pendingRanges,
      isFiltering,
      error: error ?? null,
      dataUpdatedAt,
      response: filteredValues,
      totalRows: data.length,
      stats,
      deliveryPace,
      duplicateGroups,
      deliveryDates,
      pendingProducers,
      filter,
      setStatusFilter,
      setPageSize: changePageSize,
      resetFilter,
      hasActiveFilter,
      sort,
      toggleSort,
      page,
      setPage,
      totalPages,
      paginatedRows,
      producerOf,
      focusedProducer,
      focusProducer,
      selectedRanges,
      selectedRows,
      selectRanges,
      toggleRowSelection,
      toggleSelectAllOnPage,
      clearSelection,
      isPageFullySelected,
      updateStatus,
      updateAllToNoDeliveryStatus,
      updateSelectedStatus,
      updateObservations,
      deleteRecord,
      editRecord,
      refetch,
    }),
    [
      isLoading,
      isFetching,
      isTogglePending,
      isBulkPending,
      isObservationPending,
      pendingRanges,
      isFiltering,
      error,
      dataUpdatedAt,
      filteredValues,
      data.length,
      stats,
      deliveryPace,
      duplicateGroups,
      deliveryDates,
      pendingProducers,
      filter,
      setStatusFilter,
      changePageSize,
      resetFilter,
      hasActiveFilter,
      sort,
      toggleSort,
      page,
      setPage,
      totalPages,
      paginatedRows,
      producerOf,
      focusedProducer,
      focusProducer,
      selectedRanges,
      selectedRows,
      selectRanges,
      toggleRowSelection,
      toggleSelectAllOnPage,
      clearSelection,
      isPageFullySelected,
      updateStatus,
      updateAllToNoDeliveryStatus,
      updateSelectedStatus,
      updateObservations,
      deleteRecord,
      editRecord,
      refetch,
    ]
  );

  return (
    <SheetSearchContext.Provider value={searchValue}>
      <SheetContext.Provider value={value}>{children}</SheetContext.Provider>
    </SheetSearchContext.Provider>
  );
}
