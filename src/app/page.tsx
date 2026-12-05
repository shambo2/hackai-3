import Link from "next/link";
import { BRAND } from "@/config/brand";
import { Card, Icon, Theme, buttonClasses } from "@/components/ui";

// Placeholder. frontend-engineer replaces this with the target picker (F1).
export default function Home() {
  return (
    <Theme theme="auto" root className="flex items-center justify-center px-4 py-16">
      <main className="w-full max-w-xl">
        <p className="text-micro font-semibold uppercase tracking-[0.14em] text-accent-text">{BRAND.name}</p>
        <h1 className="mt-3 font-serif text-display text-ink text-balance">{BRAND.tagline}</h1>
        <p className="mt-4 text-body text-ink-muted text-pretty">{BRAND.description}</p>
        <Card tone="sunken" className="mt-8 flex items-center gap-3 text-caption text-ink-muted">
          <Icon name="info" className="shrink-0" />
          The target picker is being built. The design system lives at the style guide.
        </Card>
        <Link href="/dev/ui" className={buttonClasses({ size: "lg", className: "mt-6" })}>
          Open the style guide <Icon name="arrowRight" />
        </Link>
      </main>
    </Theme>
  );
}
