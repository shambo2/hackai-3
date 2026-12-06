import { describe, expect, it } from "vitest";
import { jumpDelta } from "./useScrollGlide";

// QA: edge cases for jumpDelta (anchor tops in content coordinates, document order). The second
// argument is the visible top: scrollTop plus the column's top padding (taken as 0 here).
describe("jumpDelta edge cases (QA)", () => {
  it("scrolled down + a new item inserted above: the new anchor is skipped, the first old anchor above the visible top gives the jump", () => {
    // New feed item (no previous top) lands at 0; old items at 0 and 200 move down 140. Viewer at 400.
    expect(
      jumpDelta(
        [
          { before: undefined, now: 0 },
          { before: 0, now: 140 },
          { before: 200, now: 340 },
          { before: 600, now: 740 },
        ],
        400,
      ),
    ).toBe(140);
  });

  it("at visible top 0: only an anchor at the very top (within the 1px tolerance) can count", () => {
    expect(jumpDelta([{ before: 0, now: 90 }], 0)).toBe(90);
    expect(jumpDelta([{ before: 1, now: 91 }], 0)).toBe(90);
    expect(jumpDelta([{ before: 2, now: 92 }], 0)).toBe(0);
  });

  it("the first moved anchor wins, even if a later one moved more", () => {
    expect(jumpDelta([{ before: 0, now: 50 }, { before: 100, now: 300 }], 200)).toBe(50);
  });

  it("content shrinking above the visible top gives a negative delta (the hook's delta < MIN_MOVE guard ignores it)", () => {
    expect(jumpDelta([{ before: 0, now: 0 }, { before: 200, now: 120 }], 300)).toBe(-80);
  });

  it("TRADE-OFF: growth inside the anchor that contains the visible top is NOT absorbed", () => {
    // Anchor A spans 200..700 and contains scrollTop 300. Something inside A at ~250 (above the
    // visible top) grows by 100, so what the viewer sees shifts down 100px. A's top did not move, and
    // the next anchor (before 700) starts below the visible top, so it is skipped: no jump, no glide.
    // Accepted trade-off of the "only at or above the visible top" rule (it keeps the offer form
    // opening from triggering a glide); this test pins the behaviour so a change is deliberate.
    expect(
      jumpDelta(
        [
          { before: 0, now: 0 },
          { before: 200, now: 200 },
          { before: 700, now: 800 },
        ],
        300,
      ),
    ).toBe(0);
  });
});
