'use client';

import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';

/**
 * F25 · one place that registers the React hook of GSAP (official skill `gsap-react`: register
 * before any `useGSAP`). Components import `gsap` and `useGSAP` from here; GSAP only runs in the
 * browser (inside `useGSAP`, which never runs during the server render).
 */
gsap.registerPlugin(useGSAP);

export { gsap, useGSAP };
