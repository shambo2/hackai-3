import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { countdown, mapSummary, optionLabel, quotedAmount, relativeTime, stageHeadline } from "./format";
import { fixtureTimeline } from "./fixture";

const now = Date.parse("2026-12-06T15:00:00.000Z");

describe("format", () => {
  it("countdown shows m:ss only within the hour", () => {
    expect(countdown(null, now)).toBeNull();
    expect(countdown("2026-12-06T15:00:42.000Z", now)).toBe("0:42");
    expect(countdown("2026-12-06T15:02:05.000Z", now)).toBe("2:05");
    expect(countdown("2026-12-06T14:59:00.000Z", now)).toBeNull();
    expect(countdown("2026-12-07T15:00:00.000Z", now)).toBeNull();
  });

  it("relative times", () => {
    expect(relativeTime("2026-12-06T15:00:00.000Z", now)).toBe("now");
    expect(relativeTime("2026-12-06T14:59:30.000Z", now)).toBe("30s");
    expect(relativeTime("2026-12-06T14:50:00.000Z", now)).toBe("10m");
    expect(relativeTime("2026-12-07T00:00:00.000Z", now)).toBe("now");
  });

  it("stage headlines are plain words", () => {
    const at = (n: number) => stageHeadline(applyEvents(null, DEMO_EVENTS.slice(0, n))!);
    const after = (type: string) => DEMO_EVENTS.findIndex((e) => e.type === type) + 1;
    expect(at(1)).toBe("Looking for creators who worked with Lumen Skincare");
    expect(at(after("check.status"))).toBe("3 insiders, 3 warm paths");
    expect(at(after("route.answered"))).toBe("1 answer in, 2 still on the way");
    expect(at(DEMO_EVENTS.length)).toBe("Your brief is ready");
  });

  it("after a stall the headline says what happens next, not a smaller count", () => {
    const i = DEMO_EVENTS.findIndex((e) => e.type === "route.stalled");
    const snap = applyEvents(null, DEMO_EVENTS.slice(0, i + 1))!;
    const stalled = snap.routes.find((r) => r.status === "stalled")!;
    expect(stageHeadline(snap)).toBe(`${stalled.insiderName.split(" ")[0]} didn't answer, trying another path`);
  });

  it("quotedAmount pulls the exact dollar figure from a note", () => {
    expect(quotedAmount("Paid $1,800, net-60. Ask for Dana.")).toBe("$1,800");
    expect(quotedAmount("they paid $2500 in the end")).toBe("$2,500");
    expect(quotedAmount("about $1.8k")).toBe("$1,800");
    expect(quotedAmount("$2k flat")).toBe("$2,000");
    expect(quotedAmount("no money talk")).toBeNull();
    expect(quotedAmount(null)).toBeNull();
  });

  it("again options get friendly labels; others pass through", () => {
    expect(optionLabel("again", "unsure")).toBe("Not sure");
    expect(optionLabel("rate_range", "$500-$1,500")).toBe("$500-$1,500");
  });

  it("the fixture timeline is compressed and ordered", () => {
    const t = fixtureTimeline(1);
    expect(t[0].event.id).toBe(2);
    expect(t.every((x) => x.delay >= 250 && x.delay <= 2500)).toBe(true);
  });

  it("mapSummary says 'path is' for one lit path and 'paths are' otherwise", () => {
    expect(mapSummary(12, [["You", "Tamsin Reid", "Leah Ferreira"]])).toBe("You, 12 people and brands. 1 warm path is lit: You to Tamsin Reid to Leah Ferreira.");
    expect(mapSummary(12, [["You", "A"], ["You", "B"]])).toBe("You, 12 people and brands. 2 warm paths are lit: You to A; You to B.");
    expect(mapSummary(3, [])).toBe("You, 3 people and brands. 0 warm paths are lit.");
  });
});
