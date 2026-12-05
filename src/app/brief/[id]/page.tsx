import type { Metadata } from "next";
import { Suspense } from "react";
import { BriefView, BriefViewSkeleton } from "@/components/brief/BriefView";

export const metadata: Metadata = { title: "Brief" };

export default function BriefPage({ params }: PageProps<"/brief/[id]">) {
  return (
    <Suspense fallback={<BriefViewSkeleton />}>
      {params.then(({ id }) => (
        <BriefView key={id} checkId={id} />
      ))}
    </Suspense>
  );
}
