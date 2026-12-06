"use client";

import { useState, type ReactNode } from "react";
import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  safePolygon,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { evidenceLabel, type EvidenceType } from "./tokens";

export interface CitationSource {
  /** Answer or evidence id, e.g. "ans_3" or "ev_12". */
  id: string;
  kind: EvidenceType;
  /** Human-readable name, e.g. "Tessa's answer". Shown instead of the id. */
  label?: string;
  /** Who it came from, as a role, e.g. "Insider at Lumen Skincare" or "Client of Brightline Creator Management". */
  author?: string;
  /** The cited text or a one-line summary. */
  excerpt?: ReactNode;
  /** Relative or absolute time label. */
  when?: string;
  /** Type name shown instead of the kind's name when the kind would mislead ("Public source", not "Paid post"). */
  kindLabel?: string;
  /** The author as a phrase after the label, for screen readers: "a client of Brightline Creator Management". */
  authorPhrase?: string;
  /** Optional link to the answer/evidence on the board. */
  href?: string;
}

export interface CitationMarkProps {
  source: CitationSource;
  /** Display index ("1", "2"); defaults to the id. */
  index?: number | string;
  className?: string;
}

const kindIcon: Record<EvidenceType, IconName> = { email: "mail", invoice: "invoice", post: "post", answer: "answer", contract: "contract" };

/**
 * Inline citation with a source card.
 * - Tap / click / Enter opens it (a second explicit tap closes it).
 * - Mouse hover opens it (pointerType "mouse" only), with a safe triangle
 *   so the pointer can travel into the card and use the link.
 * - Keyboard focus (focus-visible) opens it.
 * - Outside pointerdown or Escape closes it.
 * The card is portalled to <body> so no transformed or overflow-hidden
 * ancestor can trap it; it copies the nearest data-theme so tokens resolve.
 */
export function CitationMark({ source, index, className }: CitationMarkProps) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<string | undefined>(undefined);
  // Elements held in state (not refs) so nothing ref-like is read in render.
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [tip, setTip] = useState<HTMLDivElement | null>(null);

  const { floatingStyles, context } = useFloating({
    open,
    elements: { reference: anchor, floating: tip },
    onOpenChange(next, event) {
      if (next) {
        // Copy the trigger's theme onto the portalled card so tokens resolve.
        const el = event?.target instanceof Element ? event.target : null;
        setTheme(el?.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined);
      }
      setOpen(next);
    },
    placement: "top",
    strategy: "fixed",
    middleware: [offset(8), flip({ padding: 12, fallbackPlacements: ["bottom"] }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });

  const interactive = Boolean(source.href);
  const hover = useHover(context, { mouseOnly: true, delay: { open: 60, close: 80 }, handleClose: safePolygon() });
  const focus = useFocus(context, { visibleOnly: true });
  // toggle: a second explicit tap closes. stickIfOpen (default) means a click
  // after a hover/focus open keeps it open instead of toggling it shut.
  const click = useClick(context, { toggle: true, stickIfOpen: true });
  const dismiss = useDismiss(context, { outsidePressEvent: "pointerdown", escapeKey: true });
  const role = useRole(context, { role: interactive ? "dialog" : "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, click, dismiss, role]);

  const name = source.label ?? source.id;
  const kindName = source.kindLabel ?? evidenceLabel[source.kind];
  const from = source.authorPhrase ? `, ${source.authorPhrase}` : source.author ? ` from ${source.author}` : "";
  const label = `Source ${index ?? name}: ${source.label ?? kindName}${from}`;

  const card = (
    <div
      ref={setTip}
      style={floatingStyles}
      data-theme={theme}
      className="z-[1000] w-[min(22rem,calc(100vw-24px))] bg-transparent font-sans not-italic font-normal normal-case tracking-normal"
      aria-label={interactive ? label : undefined}
      {...getFloatingProps()}
    >
      <div className="glass motion-toast rounded-lg p-4 text-left text-ink">
        {/* Type and date on one line, the name on its own full-width row below: no cramped three-column header. */}
        <p className="flex items-center gap-2 text-micro font-semibold leading-tight text-ink-muted">
          <Icon name={kindIcon[source.kind]} className="shrink-0" />
          <span className="shrink-0">{kindName}</span>
          {source.when ? <span className="ml-auto shrink-0 font-medium text-ink-subtle">{source.when}</span> : null}
        </p>
        {/* At most two lines: a long name ("Contract with Brightline Creator Management") never stacks four high. */}
        <p className="mt-1 line-clamp-2 text-caption font-semibold leading-snug text-ink" title={name}>
          {name}
        </p>
        {source.excerpt ? <p className="mt-1.5 text-caption text-ink text-pretty">{source.excerpt}</p> : null}
        {source.author ? <p className="mt-1 text-micro text-ink-muted">{source.author}</p> : null}
        {source.href ? (
          <a
            href={source.href}
            className="mt-2 inline-flex min-h-11 items-center gap-1 text-micro font-semibold text-accent-text underline-offset-4 hover:underline"
          >
            Open source <Icon name="arrowRight" />
          </a>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        aria-label={label}
        aria-expanded={open}
        data-state={open ? "open" : "closed"}
        className={cn(
          // A small, quiet number with a hairline ring, the same for every source kind (the source
          // card names the kind); brightens to full ink on hover, focus and while open.
          "relative mx-[3px] first:ml-[7px] inline-flex h-[1.4em] min-w-[1.4em] -translate-y-[0.25em] items-center justify-center rounded-full px-1 align-baseline",
          "font-mono not-italic text-[length:calc(var(--fs-cite)*0.85)] font-semibold leading-none tabular",
          "text-ink-muted shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_22%,transparent)] transition-colors duration-[var(--dur-fast)] hover:text-ink focus-visible:text-ink data-[state=open]:text-ink",
          "data-[state=open]:shadow-[inset_0_0_0_1.5px_currentColor]",
          // Touch: 44 x 44 px hit area per mark, spaced so neighbours never overlap (WCAG 2.5.8 / HIG).
          // Mouse: 44 px tall, at least 28 px wide, so the marks can sit closer.
          "pointer-coarse:mx-[11px]",
          "after:absolute after:left-1/2 after:top-1/2 after:h-[max(44px,100%)] after:w-[max(28px,100%)] after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] pointer-coarse:after:w-[max(44px,100%)]",
          className,
        )}
        {...getReferenceProps()}
      >
        {index ?? name}
      </button>
      {open ? (
        <FloatingPortal>
          {interactive ? (
            <FloatingFocusManager context={context} modal={false} initialFocus={-1} returnFocus={false}>
              {card}
            </FloatingFocusManager>
          ) : (
            card
          )}
        </FloatingPortal>
      ) : null}
    </>
  );
}
