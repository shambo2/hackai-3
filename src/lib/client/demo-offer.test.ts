import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS, DEMO_FIXTURE_OFFER_TEXT } from "@/lib/api/demo-fixture";
import { DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";

describe("fixture offer", () => {
  it("is the exact text the real server checks, so rehearsing on the fixture matches the demo", () => {
    expect(DEMO_FIXTURE_OFFER_TEXT).toBe(DEMO_OFFER_TEXT);
    expect(applyEvents(null, DEMO_EVENTS)!.check.offerText).toBe(DEMO_OFFER_TEXT);
  });

  it("plays all six claims", () => {
    expect(applyEvents(null, DEMO_EVENTS)!.offerFlags).toHaveLength(6);
  });
});
