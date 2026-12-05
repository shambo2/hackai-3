import { describe, expect, it } from "vitest";
import { groundBrief } from "./grounding";
import type { BriefItemInput } from "./types";

const answers = ["ans_1", "ans_2"];
const evidence = ["ev_1"];
const item = (id: string, citations: string[]): BriefItemInput => ({ id, kind: "ask_for", text: id, citations });

describe("groundBrief", () => {
  it("keeps items whose citations all exist (answers ∪ evidence), preserving order", () => {
    const items = [item("a", ["ans_1"]), item("b", ["ev_1", "ans_2"])];
    const r = groundBrief(items, answers, evidence);
    expect(r.kept).toEqual(items);
    expect(r.dropped).toEqual([]);
  });

  it("drops uncited items", () => {
    const r = groundBrief([item("a", [])], answers, evidence);
    expect(r.kept).toEqual([]);
    expect(r.dropped).toEqual([{ item: item("a", []), reason: "no_citations", unknownIds: [] }]);
  });

  it("drops dangling (unknown) citations", () => {
    const r = groundBrief([item("a", ["ans_404"])], answers, evidence);
    expect(r.dropped[0]).toMatchObject({ reason: "unknown_citation", unknownIds: ["ans_404"] });
  });

  it("drops mixed valid/invalid citations, listing only the unknown ones", () => {
    const r = groundBrief([item("ok", ["ans_1"]), item("mixed", ["ans_1", "ghost", "ev_1"])], answers, evidence);
    expect(r.kept.map((k) => k.id)).toEqual(["ok"]);
    expect(r.dropped).toHaveLength(1);
    expect(r.dropped[0].item.id).toBe("mixed");
    expect(r.dropped[0].unknownIds).toEqual(["ghost"]);
  });

  it("treats a non-array citations value (bad JSON) as uncited; no id sets → everything cited is dangling", () => {
    const bad = { kind: "avoid", text: "x", citations: null } as unknown as BriefItemInput;
    expect(groundBrief([bad], answers).dropped[0].reason).toBe("no_citations");
    expect(groundBrief([item("a", ["ans_1"])]).dropped[0].reason).toBe("unknown_citation");
  });
});
