import type { Metadata } from "next";
import { Suspense } from "react";
import { Board } from "@/components/board/Board";
import { BoardFallback } from "@/components/board/BoardFallback";

export const metadata: Metadata = { title: "Live board" };

export default function CheckPage({ params }: PageProps<"/check/[id]">) {
  return (
    <Suspense fallback={<BoardFallback />}>
      {params.then(({ id }) => (
        <Board key={id} checkId={id} />
      ))}
    </Suspense>
  );
}
