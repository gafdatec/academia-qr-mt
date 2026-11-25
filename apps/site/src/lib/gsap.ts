'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/**
 * F27 · the only place that registers GSAP plugins (official skills `gsap-react` and
 * `gsap-plugins`: register once, before any `useGSAP`, never inside a component). All plugins
 * ship in the public `gsap` package. GSAP only runs inside `useGSAP`, never during the build.
 */
gsap.registerPlugin(useGSAP, DrawSVGPlugin, ScrollTrigger);

/** Media query used with `gsap.matchMedia()`: motion only when the visitor allows it. */
export const MOTION_OK = '(prefers-reduced-motion: no-preference)';

export { gsap, ScrollTrigger, useGSAP };
