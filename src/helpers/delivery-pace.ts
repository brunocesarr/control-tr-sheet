/**
 * Delivery dates: parsing what the sheet holds, writing today's date, and
 * turning the dates into a season pace ("38 per week, ~6 weeks to go").
 *
 * Dates travel as ISO 'YYYY-MM-DD' strings everywhere in the app; only the
 * spreadsheet cell holds a Sheets date serial (so the column sorts and
 * filters as dates in Google Sheets).
 */

const TIME_ZONE = 'America/Sao_Paulo';
const DAY_MS = 86_400_000;

/** Today's date in Brasília, as 'YYYY-MM-DD'. */
export function todayIso(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
}

function isValidIso(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * Reads what a person or the app put in the date column: 'dd/mm/yyyy',
 * 'dd/mm/yy', 'yyyy-mm-dd' (optionally followed by a time). Anything else
 * is treated as "no date" rather than guessed.
 */
export function parseSheetDate(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;

  let year: number;
  let month: number;
  let day: number;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(text);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (br) {
    [day, month, year] = [Number(br[1]), Number(br[2]), Number(br[3])];
    if (year < 100) year += 2000;
  } else {
    return null;
  }

  return isValidIso(year, month, day) ? `${year}-${pad(month)}-${pad(day)}` : null;
}

/** Google Sheets date serial: days since 1899-12-30. */
export function isoToSheetSerial(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return Math.round(
    (Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1) - Date.UTC(1899, 11, 30)) / DAY_MS
  );
}

/** 'YYYY-MM-DD' → 'dd/mm/yyyy' for display. */
export function formatIsoDate(iso: string, withYear = true): string {
  const [year, month, day] = iso.split('-');
  return withYear ? `${day}/${month}/${year}` : `${day}/${month}`;
}

/** Monday (ISO week start) of the week containing `iso`, as an ISO date. */
function weekStart(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  const offset = (date.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(date.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
}

export interface WeekBucket {
  /** Monday of the week, ISO. */
  start: string;
  count: number;
}

export interface DeliveryPace {
  /** Oldest first, ending with the current week. */
  weeks: WeekBucket[];
  /** Average deliveries per week over the last full weeks (excludes this one). */
  perWeek: number;
  /** Weeks needed to clear `pending` at that pace; null without a pace. */
  weeksToFinish: number | null;
  /** ISO date the pace projects completion on; null without a pace. */
  projectedFinish: string | null;
  /** How many records carry a date at all. */
  dated: number;
}

/**
 * Season pace from the delivery dates.
 *
 * The average uses the last `basis` FULL weeks: the current week is still
 * filling up and would drag the pace down every Monday.
 */
export function computeDeliveryPace(
  deliveredDates: readonly (string | null | undefined)[],
  pending: number,
  {
    today = todayIso(),
    weeks = 8,
    basis = 4,
  }: { today?: string; weeks?: number; basis?: number } = {}
): DeliveryPace {
  const currentWeek = weekStart(today);
  const buckets: WeekBucket[] = [];
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const start = new Date(Date.parse(`${currentWeek}T00:00:00Z`) - index * 7 * DAY_MS)
      .toISOString()
      .slice(0, 10);
    buckets.push({ start, count: 0 });
  }

  const byStart = new Map(buckets.map((bucket) => [bucket.start, bucket]));
  let dated = 0;
  for (const iso of deliveredDates) {
    if (!iso) continue;
    dated += 1;
    const bucket = byStart.get(weekStart(iso));
    if (bucket) bucket.count += 1;
  }

  const fullWeeks = buckets.slice(0, -1).slice(-basis);
  const perWeek =
    fullWeeks.length === 0
      ? 0
      : fullWeeks.reduce((sum, bucket) => sum + bucket.count, 0) / fullWeeks.length;

  const weeksToFinish = perWeek > 0 ? Math.ceil(pending / perWeek) : pending === 0 ? 0 : null;
  const projectedFinish =
    weeksToFinish === null
      ? null
      : new Date(Date.parse(`${today}T00:00:00Z`) + weeksToFinish * 7 * DAY_MS)
          .toISOString()
          .slice(0, 10);

  return { weeks: buckets, perWeek, weeksToFinish, projectedFinish, dated };
}

export type DeadlineLevel = 'calm' | 'soon' | 'urgent' | 'overdue' | 'done';

export interface DeadlineStatus {
  /** ISO date of the deadline. */
  deadline: string;
  /** Whole days from today to the deadline; negative once it has passed. */
  daysLeft: number;
  level: DeadlineLevel;
  /** Deliveries per week needed to clear `pending` by the deadline. */
  neededPerWeek: number | null;
  /** True when the current pace finishes after the deadline. */
  behindPace: boolean;
}

/**
 * Where the season stands against its deadline.
 *
 * - done: nothing pending (the deadline no longer matters)
 * - overdue: deadline passed with records pending
 * - urgent: 7 days or less
 * - soon: 30 days or less, or the pace finishes after the deadline
 * - calm: otherwise
 */
export function computeDeadlineStatus(
  deadline: string,
  pending: number,
  pace: DeliveryPace | null,
  today: string = todayIso()
): DeadlineStatus {
  const daysLeft = Math.round(
    (Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS
  );
  // The deadline day itself still counts as a working day.
  const weeksLeft = Math.max(daysLeft + 1, 1) / 7;
  const neededPerWeek = pending > 0 && daysLeft >= 0 ? Math.ceil(pending / weeksLeft) : null;
  const behindPace =
    pending > 0 &&
    pace !== null &&
    pace.dated > 0 &&
    (pace.projectedFinish === null || pace.projectedFinish > deadline);

  let level: DeadlineLevel;
  if (pending === 0) level = 'done';
  else if (daysLeft < 0) level = 'overdue';
  else if (daysLeft <= 7) level = 'urgent';
  else if (daysLeft <= 30 || behindPace) level = 'soon';
  else level = 'calm';

  return { deadline, daysLeft, level, neededPerWeek, behindPace };
}

// ── Delivery chart ──────────────────────────────────────────────────────────

export type DeliveryGrain = 'day' | 'week' | 'month';

export interface DeliveryBucket {
  /** First day of the bucket, ISO. */
  start: string;
  /** Last day of the bucket, ISO (inclusive). */
  end: string;
  count: number;
  /** True for the bucket that contains today (still filling up). */
  current: boolean;
}

const MONTHS_SHORT = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];
const MONTHS_LONG = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function monthStart(iso: string, offset = 0): string {
  const [year, month] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + offset, 1));
  return date.toISOString().slice(0, 10);
}

/**
 * Deliveries per day, week (Monday start) or month, oldest first, ending
 * with the bucket that contains `today`. Empty buckets are kept (a zero is
 * information: nothing was delivered that week).
 */
export function bucketDeliveries(
  dates: readonly string[],
  grain: DeliveryGrain,
  count: number,
  today: string = todayIso()
): DeliveryBucket[] {
  const buckets: DeliveryBucket[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    let start: string;
    let end: string;
    if (grain === 'day') {
      start = addDays(today, -index);
      end = start;
    } else if (grain === 'week') {
      start = addDays(weekStart(today), -7 * index);
      end = addDays(start, 6);
    } else {
      start = monthStart(today, -index);
      end = addDays(monthStart(today, -index + 1), -1);
    }
    buckets.push({ start, end, count: 0, current: index === 0 });
  }

  const first = buckets[0]?.start ?? today;
  const last = buckets.at(-1)?.end ?? today;
  for (const iso of dates) {
    if (iso < first || iso > last) continue;
    // Buckets are contiguous and sorted: the last one starting on or before
    // the date is the one that holds it.
    for (let index = buckets.length - 1; index >= 0; index -= 1) {
      const bucket = buckets[index]!;
      if (bucket.start <= iso) {
        bucket.count += 1;
        break;
      }
    }
  }
  return buckets;
}

/** Short axis label: '23/12' for days and weeks, 'dez' for months. */
export function bucketAxisLabel(bucket: DeliveryBucket, grain: DeliveryGrain): string {
  if (grain === 'month') return MONTHS_SHORT[Number(bucket.start.slice(5, 7)) - 1] ?? '';
  return formatIsoDate(bucket.start, false);
}

/** Full name for tooltips and the table view. */
export function bucketLongLabel(bucket: DeliveryBucket, grain: DeliveryGrain): string {
  if (grain === 'day') return formatIsoDate(bucket.start);
  if (grain === 'week') {
    return `Semana de ${formatIsoDate(bucket.start, false)} a ${formatIsoDate(bucket.end, false)}`;
  }
  const month = MONTHS_LONG[Number(bucket.start.slice(5, 7)) - 1] ?? '';
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} de ${bucket.start.slice(0, 4)}`;
}

/** How many of `dates` fall today and in the current week. */
export function recentDeliveries(
  dates: readonly string[],
  today: string = todayIso()
): { today: number; week: number } {
  const monday = weekStart(today);
  let onToday = 0;
  let onWeek = 0;
  for (const iso of dates) {
    if (iso === today) onToday += 1;
    if (iso >= monday && iso <= today) onWeek += 1;
  }
  return { today: onToday, week: onWeek };
}
