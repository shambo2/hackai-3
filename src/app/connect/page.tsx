import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { Theme } from "@/components/ui";
import { ConnectView } from "@/components/connect/ConnectView";

export const metadata: Metadata = { title: "Where your network comes from", robots: { index: false } };

export default function ConnectPage() {
  return (
    <Theme theme="auto" root className="flex justify-center px-4 pb-10 pt-[max(2.5rem,10vh)] sm:px-8">
      {/* Wide enough for two "More sources" columns at 1280+; the top stays a 576px column. */}
      <main className="w-full max-w-5xl">
        <p className="mx-auto mb-5 max-w-xl px-1 text-caption font-semibold text-ink-subtle">{BRAND.name}</p>
        <ConnectView />
      </main>
    </Theme>
  );
}
