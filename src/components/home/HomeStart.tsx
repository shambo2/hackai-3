"use client";

import { useState } from "react";
import { Card } from "@/components/ui";
import type { CheckTargetKind } from "@/lib/api/contracts";
import { START_ABOUT, StartForm } from "./StartForm";

/** The start card and the line under it; the line follows the Brand / Manager switch. */
export function HomeStart({ initialKind = "brand" }: { initialKind?: CheckTargetKind }) {
  const [kind, setKind] = useState<CheckTargetKind>(initialKind);
  return (
    <>
      {/* One glass slab over the field: the form is the only thing on the page. */}
      <Card tone="glass" padding="lg">
        <StartForm initialKind={initialKind} onKindChange={setKind} />
      </Card>
      <p className="mt-8 px-1 text-caption text-ink-muted text-pretty">{START_ABOUT[kind]}</p>
    </>
  );
}
