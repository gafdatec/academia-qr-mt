'use client';

import { type Config, type DriveStep, driver, type PopoverDOM } from 'driver.js';
import { gsap } from 'gsap';
import { prefersReducedMotion } from './motion';
import type { ResolvedStep } from './tour-steps';

export interface TourOutcome {
  /** COMPLETED = "Listo" on the last step; anything else (Esc, X, "Saltar guía") = DISMISSED. */
  status: 'COMPLETED' | 'DISMISSED';
  /** Last step seen (0-based). */
  step: number;
}

export interface RunTourOptions {
  /** Guide name, shown on top of every card ("Guía · Alumnos"). */
  title: string;
  steps: readonly ResolvedStep[];
  onFinish: (outcome: TourOutcome) => void;
}

const POPOVER_CLASS = 'alq-tour';

/** Height kept free at the top: the sticky top bar of the shells (F26: it hid the target). */
const TOP_INSET = 88;

/** Inside a `position: fixed | sticky` box (the top bar, the sidebar, a floating card). */
export function isPinned(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const { position } = window.getComputedStyle(node);
    if (position === 'fixed' || position === 'sticky') return true;
  }
  return false;
}

/**
 * Driver.js only scrolls when the element is out of the viewport; one under the sticky top bar
 * counts as visible. Center it first (instantly, so the highlight is drawn in place).
 */
export function revealTarget(
  element: Element,
  viewportHeight = window.innerHeight,
  pinned: (element: Element) => boolean = isPinned,
): boolean {
  // The top bar, the sidebar and other fixed parts never scroll: nothing to reveal.
  if (pinned(element)) return false;
  const box = element.getBoundingClientRect();
  const hidden = box.top < TOP_INSET || box.bottom > viewportHeight;
  if (!hidden) return false;
  const tall = box.height > viewportHeight - TOP_INSET;
  element.scrollIntoView({ block: tall ? 'start' : 'center', inline: 'nearest', behavior: 'auto' });
  return true;
}

/** Driver.js settings shared by every guide (texts in Spanish, theme colors, keyboard). */
export function tourConfig(reduced: boolean): Config {
  return {
    animate: !reduced,
    smoothScroll: !reduced,
    allowClose: true,
    allowKeyboardControl: true,
    // A click outside the card must not lose the guide; Esc and "Saltar guía" close it.
    overlayClickBehavior: 'none',
    overlayColor: 'var(--color-brand-950)',
    overlayOpacity: 0.7,
    stagePadding: 8,
    stageRadius: 12,
    popoverOffset: 14,
    popoverClass: POPOVER_CLASS,
    disableActiveInteraction: true,
    showProgress: false,
    showButtons: ['next', 'previous', 'close'],
    nextBtnText: 'Siguiente',
    prevBtnText: 'Anterior',
    doneBtnText: 'Listo',
    closeBtnLabel: 'Cerrar la guía',
  };
}

function toDriveStep(step: ResolvedStep): DriveStep {
  return {
    element: step.element ?? undefined,
    popover: {
      title: step.title,
      description: step.body,
      side: step.element ? step.side : undefined,
      align: step.element ? step.align : undefined,
    },
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Builds the card of one step on top of Driver.js's popover: eyebrow with the guide and the
 * step count, a progress bar, "Saltar guía" on the left of the buttons; then animates it
 * (GSAP: card, texts in cascade, bar from the previous step's length).
 */
function decorate(
  popover: PopoverDOM,
  ctx: { title: string; index: number; total: number; previous: number; skip: () => void },
) {
  const { wrapper, title, description, footer, progress, previousButton, nextButton } = popover;
  const ids = `alq-tour-${ctx.index}`;
  title.id = `${ids}-title`;
  description.id = `${ids}-body`;
  wrapper.setAttribute('role', 'dialog');
  wrapper.setAttribute('aria-labelledby', title.id);
  wrapper.setAttribute('aria-describedby', description.id);

  const eyebrow = el('div', 'alq-tour-eyebrow');
  eyebrow.append(
    el('span', 'alq-tour-guide', `Guía · ${ctx.title}`),
    el('span', 'alq-tour-count', `${ctx.index + 1} de ${ctx.total}`),
  );
  title.before(eyebrow);

  const bar = el('div', 'alq-tour-progress');
  bar.setAttribute('aria-hidden', 'true');
  const fill = el('span', 'alq-tour-progress-fill');
  bar.append(fill);
  description.after(bar);

  progress.style.display = 'none';
  if (ctx.index === 0) previousButton.style.display = 'none';
  nextButton.classList.add('alq-tour-primary');
  if (ctx.index < ctx.total - 1) {
    const skip = el('button', 'alq-tour-skip', 'Saltar guía');
    skip.type = 'button';
    skip.addEventListener('click', ctx.skip);
    footer.prepend(skip);
  }

  const ratio = (ctx.index + 1) / ctx.total;
  if (prefersReducedMotion()) {
    gsap.set(fill, { scaleX: ratio });
    return;
  }
  gsap
    .timeline({ defaults: { ease: 'power3.out' } })
    .fromTo(
      wrapper,
      { autoAlpha: 0, y: 12, scale: 0.97 },
      { autoAlpha: 1, y: 0, scale: 1, duration: 0.34, clearProps: 'transform' },
    )
    .from(
      [eyebrow, title, description],
      { autoAlpha: 0, y: 6, duration: 0.26, stagger: 0.05 },
      '-=0.2',
    )
    .fromTo(fill, { scaleX: ctx.previous }, { scaleX: ratio, duration: 0.45 }, '<');
}

/**
 * Runs one guide with Driver.js. Returns a function that stops it (unmount, another guide):
 * stopping from outside reports nothing.
 */
export function runTour({ title, steps, onFinish }: RunTourOptions): () => void {
  if (steps.length === 0) return () => undefined;
  const reduced = prefersReducedMotion();
  let current = 0;
  let previousRatio = 0;
  let finished = false;
  let silent = false;

  const instance = driver({
    ...tourConfig(reduced),
    steps: steps.map(toDriveStep),
    onHighlightStarted: (element) => {
      if (element) revealTarget(element);
    },
    onHighlighted: (_element, _step, opts) => {
      current = opts.index ?? current;
    },
    onPopoverRender: (popover, opts) => {
      const index = opts.index ?? opts.state.activeIndex ?? 0;
      decorate(popover, {
        title,
        index,
        total: steps.length,
        previous: previousRatio,
        skip: () => instance.destroy(),
      });
      previousRatio = (index + 1) / steps.length;
    },
    onDestroyed: (_element, _step, opts) => {
      if (finished || silent) return;
      finished = true;
      const last = current >= steps.length - 1;
      onFinish({
        status: opts.reason === 'done' && last ? 'COMPLETED' : 'DISMISSED',
        step: current,
      });
    },
  });
  instance.drive();
  return () => {
    silent = true;
    if (instance.isActive()) instance.destroy();
  };
}
