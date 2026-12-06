"use client";

import { useState, useSyncExternalStore } from "react";
import { Card } from "@/components/ui";
import type { CheckTargetKind } from "@/lib/api/contracts";
import { kindFromParam } from "@/lib/client/kind-copy";
import { START_ABOUT, StartForm } from "./StartForm";

// "/?kind=manager" opens the form on Manager (the /managers empty state links there). The page
// stays static: the server renders Brand, the browser reads the query after hydration.
const subscribe = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
};
const fromUrl = () => kindFromParam(new URLSearchParams(window.location.search).get("kind") ?? undefined);
const onServer = (): CheckTargetKind => "brand";

/** The start card and the line under it; the line follows the Brand / Manager switch. */
export function HomeStart() {
  const urlKind = useSyncExternalStore(subscribe, fromUrl, onServer);
  const [picked, setPicked] = useState<CheckTargetKind | null>(null);
  const kind = picked ?? urlKind;
  return (
    <>
      {/* One glass slab over the field: the form is the only thing on the page. */}
      <Card tone="glass" padding="lg">
        <StartForm key={urlKind} initialKind={urlKind} onKindChange={setPicked} />
      </Card>
      <p className="mt-8 px-1 text-caption text-ink-muted text-pretty">{START_ABOUT[kind]}</p>
    </>
  );
}
