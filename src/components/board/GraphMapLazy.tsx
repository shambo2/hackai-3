"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui";

/** The canvas map is client-only: load it without SSR and show a quiet placeholder meanwhile. */
export const GraphMapLazy = dynamic(() => import("./GraphMap"), {
  ssr: false,
  loading: () => <Skeleton className="absolute inset-0 rounded-none" />,
});
