// Intro request through the mutual (draftIntro). Never an error on screen: any LLM failure
// (including DEMO_MODE demo_miss) falls back to a plain template (PROGRESS carry-over).
import type { Intro } from "@/lib/llm/schemas";
import type { Db } from "@/lib/db/open";
import { draftIntro } from "@/lib/llm";
import type { DraftIntroInput } from "@/lib/llm/schemas";
import { buildDraftIntroInput } from "./synthesis-input";

export function fallbackIntro(input: DraftIntroInput): Intro {
  const subject = `Quick intro: ${input.requester.name} to ${input.insider.name}`.slice(0, 100);
  const body =
    `Hi ${input.mutual.name}, could you introduce me to ${input.insider.name}? ` +
    `I'm working on a ${input.goal} and would value ten minutes of their experience. Thanks, ${input.requester.name}`;
  return { subject, body: body.slice(0, 700) };
}

/** Drafted intro for a route with a mutual; null for a direct route or unknown ids. */
export async function introForRoute(db: Db, routeId: string): Promise<Intro | null> {
  const input = buildDraftIntroInput(db, routeId);
  if (!input) return null;
  try {
    return await draftIntro(input.requester, input.mutual, input.insider, input.goal);
  } catch {
    return fallbackIntro(input);
  }
}
