/**
 * Loaded on demand by <LazyMotion> in MotionRoot, so the animation engine is a
 * separate chunk that downloads after the page is interactive.
 *
 * domMax, not the smaller domAnimation: the app uses drag (mobile drawer and
 * bottom sheet) and layout / layoutId animations (status toggle, tab and nav
 * indicators), which domAnimation does not include.
 */
import { domMax } from 'motion/react';

export default domMax;
