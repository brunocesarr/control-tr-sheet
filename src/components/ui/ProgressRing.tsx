'use client';

import * as m from 'motion/react-m';

import { springPanel } from '@/helpers/motion';

interface ProgressRingProps {
  /** 0–100. */
  value: number;
  size?: number;
  stroke?: number;
  /** Stroke colour classes, e.g. 'stroke-emerald-100' / 'stroke-emerald-500'. */
  trackClassName: string;
  barClassName: string;
  /** Text in the middle (small rings). Decorative: callers name the value. */
  label?: string;
}

/**
 * A meter drawn as a ring: the unfilled track is a lighter step of the
 * fill's own colour, so the state reads across the whole circle.
 *
 * Decorative (aria-hidden): every caller states the same value in text.
 */
export default function ProgressRing({
  value,
  size = 40,
  stroke = 4,
  trackClassName,
  barClassName,
  label,
}: ProgressRingProps) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, value));

  return (
    <span
      aria-hidden
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className={trackClassName}
        />
        <m.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - clamped / 100) }}
          transition={springPanel}
          className={clamped === 0 ? 'opacity-0' : barClassName}
        />
      </svg>
      {label && <span className="absolute text-[10px] font-semibold text-slate-700">{label}</span>}
    </span>
  );
}
