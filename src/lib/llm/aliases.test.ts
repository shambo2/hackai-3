import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import {
  JUDGE_TOKENS,
  hasActiveAlias,
  judgeAliases,
  judgeAliasesFromDb,
  maskNames,
  restoreNames,
  tokensInInput,
} from "./aliases";
import { cacheKey } from "./cache";
import { draftIntro, draftIntroSpec, synthesizeBrief, synthesizeBriefSpec } from "./calls";
import { configureLlm, fitToSchema, prepareInput, resetLlmRuntime, type CallSpec } from "./engine";
import { BriefOutputSchema, IntroSchema } from "./schemas";
import { mockTransport, setupRuntime, TEST_CONFIG } from "./test-helpers";

describe("restored names never break the output caps", () => {
  afterEach(() => resetLlmRuntime());

  const LONG = `Priya ${"X".repeat(34)}`; // 40 characters
  const names = { a: LONG, b: "Marcus Lee" };

  function keyFor<I, O>(spec: CallSpec<I, O>, raw: unknown): string {
    const { input } = prepareInput(spec, spec.inputSchema.parse(raw), judgeAliases(names));
    return cacheKey(spec.name, TEST_CONFIG.model, spec.prompt.version, input);
  }

  it("a 40-character judge name in an intro and a near-cap brief line is restored and clipped to the caps", async () => {
    expect(LONG).toHaveLength(40);
    const transport = mockTransport([new Error("network must not be used")]);
    const { cache, logs } = setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } });
    configureLlm({ nameAliases: () => judgeAliases(names) });

    const introIn = { requester: { name: "Riley Moreau" }, mutual: { name: LONG }, insider: { name: "Marcus Lee" }, goal: "paid reel deal" };
    const subject = `Quick forward via Judge A to Judge B about a paid reel, if Judge A has a minute today ok`; // < 100
    expect(subject.length).toBeLessThanOrEqual(100);
    await cache.set(keyFor(draftIntroSpec, introIn), { subject, body: "Hi Judge, could you forward this to Judge B? Thanks. Riley" });

    const briefIn = {
      answers: [{ id: "ans_1", insiderName: "Marcus Lee", rateRange: "$1,500-$2,000" }],
      evidence: [],
      context: { mutualName: LONG },
    };
    const text = `Judge A and Judge A again: ${"ask for the rate in writing ".repeat(9)}`.slice(0, 298);
    expect(text.length).toBeLessThanOrEqual(300);
    await cache.set(keyFor(synthesizeBriefSpec, briefIn), { items: [{ kind: "ask_for", text, citations: ["ans_1"] }] });

    const intro = await draftIntro(introIn.requester, introIn.mutual, introIn.insider, introIn.goal);
    expect(intro.subject.length).toBeLessThanOrEqual(100);
    expect(intro.subject.startsWith(`Quick forward via ${LONG} to Marcus Lee`)).toBe(true);
    expect(intro.subject.endsWith("…")).toBe(true);
    expect(intro.body.startsWith("Hi Priya, could you forward this to Marcus Lee?")).toBe(true);
    expect(IntroSchema.safeParse(intro).success).toBe(true);

    const items = await synthesizeBrief(briefIn.answers, briefIn.evidence, briefIn.context);
    expect(items[0]?.text.length).toBeLessThanOrEqual(300);
    expect(items[0]?.text.startsWith(`${LONG} and ${LONG} again:`)).toBe(true);
    expect(items[0]?.citations).toEqual(["ans_1"]);
    expect(BriefOutputSchema.safeParse({ items }).success).toBe(true);

    expect(transport.requests).toHaveLength(0);
    expect(logs.every((l) => l.provider === "cache")).toBe(true);
  });

  it("fitToSchema keeps the token output when clipping cannot make it valid", () => {
    const ok = { subject: "Hi", body: "Hello Judge A" };
    expect(fitToSchema(IntroSchema, { subject: "", body: "x" } as typeof ok, ok)).toEqual(ok);
    expect(fitToSchema(IntroSchema, ok, ok)).toEqual(ok);
  });
});

const A = JUDGE_TOKENS.a;
const B = JUDGE_TOKENS.b;

describe("judgeAliases", () => {
  it("falls back to the token for an empty, blank or missing name", () => {
    expect(judgeAliases({ a: "", b: "   " })).toEqual([
      { token: A, name: A },
      { token: B, name: B },
    ]);
    expect(judgeAliases({})).toEqual([
      { token: A, name: A },
      { token: B, name: B },
    ]);
    expect(hasActiveAlias(judgeAliases({ a: null }))).toBe(false);
  });

  it("trims real names", () => {
    expect(judgeAliases({ a: "  Priya Shah ", b: "Marcus Lee" })[0]).toEqual({ token: A, name: "Priya Shah" });
  });

  it("reads the judges' names from the creators table, [] without one", () => {
    const db = new Database(":memory:");
    expect(judgeAliasesFromDb(db)).toEqual([]);
    db.exec("CREATE TABLE creators(id TEXT PRIMARY KEY, name TEXT)");
    db.prepare("INSERT INTO creators VALUES (?, ?), (?, ?), (?, ?)").run(
      "cr_judge_a", "Priya Shah", "cr_judge_b", "", "cr_you", "Riley Moreau",
    );
    expect(judgeAliasesFromDb(db)).toEqual([
      { token: A, name: "Priya Shah" },
      { token: B, name: B },
    ]);
    db.close();
  });
});

describe("maskNames", () => {
  const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });

  it("replaces whole name-field values only, deep, without mutating the input", () => {
    const input = {
      answers: [{ id: "ans_judgeB", insiderName: "Marcus Lee", note: "Marcus Lee says hi" }],
      evidence: [{ id: "ev_1", creatorName: "Marcus Lee", detail: "Invoice from Marcus Lee" }],
      context: { mutualName: "Priya Shah", brand: "Lumen Skincare" },
      requester: { name: "Riley Moreau" },
      mutual: { name: "Priya Shah" },
    };
    const copy = structuredClone(input);
    const out = maskNames(input, aliases);
    expect(out.answers[0]).toEqual({ id: "ans_judgeB", insiderName: B, note: "Marcus Lee says hi" });
    expect(out.evidence[0]?.creatorName).toBe(B);
    expect(out.evidence[0]?.detail).toBe("Invoice from Marcus Lee");
    expect(out.context.mutualName).toBe(A);
    expect(out.requester.name).toBe("Riley Moreau");
    expect(out.mutual.name).toBe(A);
    expect(input).toEqual(copy);
    expect(tokensInInput(out, aliases).sort()).toEqual([A, B]);
  });

  it("is the identity when no judge is renamed", () => {
    const input = { mutual: { name: A } };
    expect(maskNames(input, judgeAliases({}))).toBe(input);
  });
});

describe("restoreNames", () => {
  it("restores full tokens, and a bare first word to the addressed person's first name", () => {
    const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });
    const out = restoreNames(
      { subject: "Quick forward to Judge B?", body: "Hi Judge, could you forward this to Judge B? Judge A's note." },
      aliases,
      { addressed: A },
    );
    expect(out).toEqual({
      subject: "Quick forward to Marcus Lee?",
      body: "Hi Priya, could you forward this to Marcus Lee? Priya Shah's note.",
    });
  });

  it("a token right after a greeting gets the first name; the full name elsewhere", () => {
    const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });
    const out = restoreNames(
      {
        subject: "Quick forward to Judge B?",
        body: "Hi Judge A, could you forward this to Judge B? Judge B has worked with them. hey Judge B! Dear Judge A. Hello Judge B.",
        other: "Hi there Judge A. Thanks Judge A. Ohi Judge B.",
      },
      aliases,
      { addressed: A },
    );
    expect(out.subject).toBe("Quick forward to Marcus Lee?");
    expect(out.body).toBe(
      "Hi Priya, could you forward this to Marcus Lee? Marcus Lee has worked with them. hey Marcus! Dear Priya. Hello Marcus.",
    );
    expect(out.other).toBe("Hi there Priya Shah. Thanks Priya Shah. Ohi Marcus Lee.");
    // An unrenamed judge keeps the whole token after a greeting.
    expect(restoreNames({ t: "Hi Judge A, ask Judge B" }, judgeAliases({ b: "Marcus Lee" })).t).toBe("Hi Judge A, ask Marcus Lee");
  });

  it("leaves a bare first word alone when nobody is addressed", () => {
    const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });
    expect(restoreNames({ t: "Hi Judge, ask Judge B" }, aliases)).toEqual({ t: "Hi Judge, ask Marcus Lee" });
  });

  it("never touches ids (citations, candidateId, id)", () => {
    const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });
    const out = restoreNames(
      { items: [{ id: "Judge A", text: "Judge A said", citations: ["Judge B", "ans_judgeB"] }] },
      aliases,
      { addressed: A },
    );
    expect(out.items[0]).toEqual({ id: "Judge A", text: "Priya Shah said", citations: ["Judge B", "ans_judgeB"] });
  });

  it("matches on word boundaries only", () => {
    const aliases = judgeAliases({ a: "Priya Shah", b: "Marcus Lee" });
    expect(restoreNames({ t: "Judge Andrew, Judge Bs, xJudge A, Judge A." }, aliases)).toEqual({
      t: "Judge Andrew, Judge Bs, xJudge A, Priya Shah.",
    });
    expect(restoreNames({ t: "Judges, xJudge, Judge." }, aliases, { addressed: A })).toEqual({
      t: "Judges, xJudge, Priya.",
    });
  });

  it("names with regex / replacement characters round-trip literally", () => {
    for (const name of ["Jo $& (Lee)", "Sam $1 Ray", "Ana (MC) [x]*+?", "$$ Bill"]) {
      const aliases = judgeAliases({ a: name, b: "Marcus Lee" });
      const masked = maskNames({ mutual: { name } }, aliases);
      expect(masked.mutual.name).toBe(A);
      const out = restoreNames({ body: "Hi Judge, Judge A here." }, aliases, { addressed: A });
      expect(out.body).toBe(`Hi ${name.split(" ")[0]}, ${name} here.`);
    }
  });

  it("names that contain the token text are replaced once, not twice", () => {
    // A joined as "Judge B", B joined as "Judge Bea": a chain of naive replaces would mangle both.
    const aliases = judgeAliases({ a: "Judge B", b: "Judge Bea" });
    const masked = maskNames({ mutual: { name: "Judge B" }, insider: { name: "Judge Bea" } }, aliases);
    expect(masked).toEqual({ mutual: { name: A }, insider: { name: B } });
    const out = restoreNames({ body: "Hi Judge, please ask Judge B. Judge A thanks you." }, aliases, { addressed: A });
    expect(out.body).toBe("Hi Judge, please ask Judge Bea. Judge B thanks you.");
  });

  it("only one judge renamed: the other token stays whole, the bare word is not split off it", () => {
    const aliases = judgeAliases({ b: "Marcus Lee" });
    const out = restoreNames({ t: "Judge A asks Judge, then Judge B." }, aliases, { addressed: B });
    expect(out.t).toBe("Judge A asks Marcus, then Marcus Lee.");
  });

  it("an empty name restores to the token (no change)", () => {
    const aliases = judgeAliases({ a: "", b: "" });
    const v = { body: "Hi Judge, ask Judge B." };
    expect(restoreNames(v, aliases, { addressed: A })).toBe(v);
  });
});
