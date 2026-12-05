import { BRAND } from "@/config/brand";
import { Card, Theme } from "@/components/ui";
import { StartForm } from "@/components/home/StartForm";

export default function Home() {
  return (
    <Theme theme="auto" root className="flex justify-center px-4 pb-10 pt-[max(2.5rem,12vh)] sm:px-8">
      <main className="w-full max-w-xl">
        <p className="mb-5 px-1 text-caption font-semibold text-ink-subtle">{BRAND.name}</p>
        {/* One glass slab over the field: the form is the only thing on the page. */}
        <Card tone="glass" padding="lg">
          <StartForm />
        </Card>
        <p className="mt-8 px-1 text-caption text-ink-muted text-pretty">{BRAND.description}</p>
      </main>
    </Theme>
  );
}
