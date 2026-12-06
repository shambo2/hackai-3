import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { indexSources, numbersFor, sortByNumber } from "./citations";

const c = (id: string) => ({ id, kind: "answer" as const });

describe("indexSources", () => {
  it("numbers sources by first use across lines, so repeats keep their number", () => {
    const items = [{ citations: [c("a"), c("b")] }, { citations: [c("x")] }, { citations: [c("a")] }];
    const idx = indexSources(items);
    expect(idx.sources.map((s) => s.id)).toEqual(["a", "b", "x"]);
    expect(items.map((i) => numbersFor(i.citations, idx))).toEqual([[1, 2], [3], [1]]);
  });

  it("continues the numbering into offer flags", () => {
    const idx = indexSources([{ citations: [c("a")] }], [{ citations: [c("p"), c("a")] }]);
    expect(idx.sources.map((s) => s.id)).toEqual(["a", "p"]);
    expect(numbersFor([c("p"), c("a")], idx)).toEqual([2, 1]);
  });

  it("matches the demo brief: every mark points at its Sources row", () => {
    const s = applyEvents(null, DEMO_EVENTS)!;
    const idx = indexSources(s.brief.items, s.offerFlags);
    const marks = s.brief.items.map((i) => numbersFor(i.citations, idx));
    // Line 3 cites ans_judgeB again: it must show 1, not restart at 1 by accident of position.
    expect(marks).toEqual([[1, 2], [3], [1]]);
    expect(idx.sources.map((x) => x.id)).toEqual(["ans_judgeB", "ev_lumen_invoice_1", "ans_seed_late", "pf_offer_domain_age", "pf_lumen_no_fees"]);
    for (const [k, item] of s.brief.items.entries()) {
      item.citations.forEach((cit, j) => expect(idx.sources[marks[k][j] - 1].id).toBe(cit.id));
    }
  });
});

describe("sortByNumber", () => {
  it("orders a line's citations by page number (display only); unknown ids last; input untouched", () => {
    const idx = indexSources([{ citations: [c("a"), c("b"), c("c"), c("d")] }]);
    const line = [c("d"), c("b"), c("zz"), c("c"), c("a")];
    const sorted = sortByNumber(line, idx);
    expect(sorted.map((x) => x.id)).toEqual(["a", "b", "c", "d", "zz"]);
    expect(numbersFor(sorted, idx)).toEqual([1, 2, 3, 4, 0]);
    expect(line.map((x) => x.id)).toEqual(["d", "b", "zz", "c", "a"]);
    expect(idx.sources.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
});
