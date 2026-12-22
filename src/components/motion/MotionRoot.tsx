'use client';

import { LazyMotion, MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';

/** Animation features arrive in their own chunk (see ./features). */
const loadFeatures = () => import('./features').then((module) => module.default);

/**
 * Wraps the dashboard (app/(dashboard)/layout.tsx), the only place with animations.
 *
 * - `LazyMotion` + `m.*` components: `motion.*` bundled the full animation
 *   engine into every page (~95 KB gzip of the dashboard's 318 KB of JS). `m`
 *   components are a thin shell and the features load asynchronously.
 *   `strict` throws if a `motion.*` component slips back in, which would
 *   silently re-bundle everything.
 * - `reducedMotion="user"` makes every component drop transform/layout
 *   animations when the OS asks for it, keeping opacity only. One wrapper
 *   replaces a `prefers-reduced-motion` check in ~15 components.
 */
export default function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
