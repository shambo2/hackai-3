"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";
import { evidenceLabel, type EvidenceType } from "./tokens";

export interface CitationSource {
  /** Answer or evidence id, e.g. "ans_3" or "ev_12". */
  id: string;
  kind: EvidenceType;
  /** Who it came from, e.g. "Priya N. (insider)". */
  author?: string;
  /** The cited text or a one-line summary. */
  excerpt?: ReactNode;
  /** Relative or absolute time label. */
  when?: string;
  /** Optional link to the answer/evidence on the board. */
  href?: string;
}

export interface CitationMarkProps {
  source: CitationSource;
  /** Display index ("1", "2"); defaults to the id. */
  index?: number | string;
  className?: string;
}

/**
 * Inline citation. Shows the source on hover, focus or tap; Escape closes.
 * Client component because touch devices do not focus buttons on tap.
 */
export function CitationMark({ source, index, className }: CitationMarkProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const id = useId();

  // Keep the card inside the viewport (phones): nudge sideways, flip below.
  useLayoutEffect(() => {
    const el = tip.current;
    if (!open || !el) return;
    el.style.marginLeft = "0px";
    el.dataset.below = "false";
    const r = el.getBoundingClientRect();
    const gutter = 12;
    let x = 0;
    if (r.left < gutter) x = gutter - r.left;
    else if (r.right > window.innerWidth - gutter) x = window.innerWidth - gutter - r.right;
    el.style.marginLeft = `${x}px`;
    if (r.top < gutter) el.dataset.below = "true";
  }, [open]);
  const color = `var(--evidence-${source.kind})`;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span
      ref={wrap}
      className={cn("relative inline-block align-baseline", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Source ${index ?? source.id}: ${evidenceLabel[source.kind]}${source.author ? ` from ${source.author}` : ""}`}
        onClick={() => setOpen((o) => !o)}
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          if (!wrap.current?.contains(e.relatedTarget as Node)) setOpen(false);
        }}
        className={cn(
          "tint-bg relative mx-0.5 inline-flex h-[1.4em] min-w-[1.6em] translate-y-[-0.1em] items-center justify-center rounded-xs px-1",
          "font-mono text-[0.72em] font-semibold leading-none tabular",
          "after:absolute after:-inset-2.5 after:content-['']",
        )}
        style={{ color }}
      >
        {index ?? source.id}
      </button>
      <span
        ref={tip}
        id={id}
        role="tooltip"
        hidden={!open}
        data-below="false"
        className={cn(
          "absolute left-1/2 z-50 w-[min(22rem,calc(100vw-24px))] -translate-x-1/2",
          "bottom-[calc(100%+8px)] data-[below=true]:top-[calc(100%+8px)] data-[below=true]:bottom-auto",
          "rounded-md border border-line bg-raised p-3 text-left shadow-3 motion-toast",
        )}
      >
        <span className="flex items-center gap-2 text-micro font-semibold" style={{ color }}>
          <Icon name={source.kind === "invoice" ? "invoice" : source.kind === "post" ? "post" : source.kind === "email" ? "mail" : "answer"} />
          {evidenceLabel[source.kind]}
          <span className="font-mono font-medium text-ink-subtle">{source.id}</span>
          {source.when ? <span className="ml-auto font-medium text-ink-subtle">{source.when}</span> : null}
        </span>
        {source.excerpt ? (
          <span className="mt-1.5 block text-caption text-ink text-pretty font-normal">{source.excerpt}</span>
        ) : null}
        {source.author ? <span className="mt-1 block text-micro text-ink-muted font-normal">{source.author}</span> : null}
        {source.href ? (
          <a href={source.href} className="mt-2 inline-flex items-center gap-1 text-micro font-semibold text-accent-text underline-offset-4 hover:underline">
            Open source <Icon name="arrowRight" />
          </a>
        ) : null}
      </span>
    </span>
  );
}
