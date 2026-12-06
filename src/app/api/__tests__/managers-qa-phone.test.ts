// QA (managers, kind fix): the phone pages read the check kind from the target row. An agency
// target is still the brand world; a manager check's /a asks the manager set (commission first,
// current option labels); the intro the mutual sees on a manager /f reads as a sentence.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InsiderPageSchema, MANAGER_COMMISSION_OPTIONS, MutualPageSchema } from "@/lib/api/contracts";
import { listRoutesForCheck, type RouteRow } from "@/lib/db";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { phoneKind } from "@/lib/server/phone";
import { POST as createCheck } from "../checks/route";
import { GET as insiderPage } from "../a/[token]/route";
import { GET as mutualPage } from "../f/[token]/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

async function routesFor(brand: string, goal: string, kind?: "manager"): Promise<RouteRow[]> {
  const res = await createCheck(postReq("/api/checks", { brand, goal, ...(kind ? { kind } : {}) }, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  return listRoutesForCheck(env.db, checkId);
}

describe("phoneKind", () => {
  it("only a manager row reads as manager; agency, brand and a missing row read as brand", () => {
    expect(phoneKind({ kind: "manager" })).toBe("manager");
    expect(phoneKind({ kind: "agency" })).toBe("brand");
    expect(phoneKind({ kind: "brand" })).toBe("brand");
    expect(phoneKind(undefined)).toBe("brand");
  });
});

describe("manager check phone pages", () => {
  it("/a: manager questions in order, commission options are the current labels", async () => {
    const routes = await routesFor(DEMO_MANAGER_ENTITIES.risky.name, DEMO_MANAGER_ENTITIES.goal, "manager");
    expect(routes.length).toBeGreaterThan(0);
    for (const r of routes) {
      const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(`/api/a/${r.token_insider}`), ctx({ token: r.token_insider }))));
      if (page.state === "waiting") throw new Error("expected a ready page");
      expect(page.brand).toEqual({ name: DEMO_MANAGER_ENTITIES.risky.name, kind: "manager" });
      expect(page.questions[0].field).toBe("commission_range");
      expect(page.questions[0].options).toEqual([...MANAGER_COMMISSION_OPTIONS]);
      expect(page.questions.map((q) => q.field)).not.toContain("rate_range");
    }
  });

  it("/f: the intro the mutual can open reads as a sentence and names the manager", async () => {
    const routes = await routesFor(DEMO_MANAGER_ENTITIES.risky.name, DEMO_MANAGER_ENTITIES.goal, "manager");
    const withMutual = routes.filter((r) => r.token_mutual);
    expect(withMutual.length).toBeGreaterThan(0);
    for (const r of withMutual) {
      const f = MutualPageSchema.parse(await body(await mutualPage(getReq(`/api/f/${r.token_mutual}`), ctx({ token: r.token_mutual! }))));
      if (f.state === "waiting") throw new Error("expected a ready page");
      expect(f.brand.kind).toBe("manager");
      expect(f.intro.body).toContain(DEMO_MANAGER_ENTITIES.risky.name);
      // The goal is a verb phrase ("deciding whether to sign"); "working on a deciding whether..." is broken copy.
      expect(f.intro.body).not.toMatch(/\bworking on an? deciding\b/i);
    }
  });
});
