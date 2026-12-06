import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS, DEMO_MUTUAL_PAGE } from "@/lib/api/demo-fixture";
import type { BoardSnapshot, MutualPageReady } from "@/lib/api/contracts";
import { stageHeadline } from "./format";
import {
  briefTitle,
  isManagerMutual,
  kindFromParam,
  lastHopRole,
  mutualAskLine,
  noAnswersYet,
  offerCheckIntro,
  offerCheckingLine,
  SAMPLE_OFFER_LABEL,
} from "./kind-copy";

const after = (type: string) => DEMO_EVENTS.findIndex((e) => e.type === type) + 1;
const waiting = (): BoardSnapshot => structuredClone(applyEvents(null, DEMO_EVENTS.slice(0, after("check.status")))!);
const asManager = (s: BoardSnapshot): BoardSnapshot => ({ ...s, target: { ...s.target, kind: "manager" } });

describe("copy per check kind", () => {
  it("board headline: insiders on a brand check, clients on a manager check", () => {
    const s = waiting();
    expect(stageHeadline(s)).toBe("3 insiders, 3 warm paths");
    expect(stageHeadline(asManager(s))).toBe("3 clients, 3 warm paths");
    const one = asManager({ ...s, insiders: s.insiders.slice(0, 1), routes: s.routes.slice(0, 1) });
    expect(stageHeadline(one)).toBe("1 client, 1 warm path");
  });

  it("brief title and offer check intro", () => {
    expect(briefTitle("Lumen Skincare", "brand")).toBe("What to know before you pitch Lumen Skincare");
    expect(briefTitle("Glow Agency", "agency")).toBe("What to know before you pitch Glow Agency");
    expect(briefTitle("Starpath Talent Group", "manager")).toBe("What to know before you sign with Starpath Talent Group");
    expect(offerCheckIntro("brand")).toBe("Claims from the offer you pasted, checked against what insiders said.");
    expect(offerCheckIntro("manager")).toBe("Claims from the offer you pasted, checked against what clients said.");
  });

  it("board lines while the offer is checked and before any answer", () => {
    expect(offerCheckingLine("brand")).toBe("Checking each claim against what insiders said…");
    expect(offerCheckingLine("manager")).toBe("Checking each claim against what clients said…");
    expect(noAnswersYet("brand")).toBe("Answers show up here the moment an insider taps Send.");
    expect(noAnswersYet("manager")).toBe("Answers show up here the moment a client taps Send.");
    expect(SAMPLE_OFFER_LABEL).not.toMatch(/pitch/i);
  });

  it("mutual page: brand wording unchanged, manager wording names the client", () => {
    const brand = DEMO_MUTUAL_PAGE as MutualPageReady;
    expect(isManagerMutual(brand)).toBe(false);
    expect(lastHopRole("brand")).toBe("Insider");
    expect(mutualAskLine({ requester: "Riley Moreau", brand: "Lumen Skincare", goal: "paid reel deal", manager: false })).toBe(
      "Riley Moreau is weighing a paid reel deal with Lumen Skincare and wants to know what they pay.",
    );

    const manager = { ...brand, brand: { name: "Starpath Talent Group" }, goal: "deciding whether to sign", why: "Judge B signed with Starpath Talent Group." };
    expect(isManagerMutual(manager)).toBe(true);
    // A contract record alone is enough, whatever the goal says.
    expect(isManagerMutual({ ...manager, goal: "next steps" })).toBe(true);
    // When the server sends the kind, it wins.
    expect(isManagerMutual({ ...manager, brand: { name: "X", kind: "brand" } })).toBe(false);
    expect(isManagerMutual({ ...brand, brand: { name: "X", kind: "manager" } })).toBe(true);
    expect(lastHopRole("manager")).toBe("Client");
    expect(mutualAskLine({ requester: "Riley Moreau", brand: "Starpath Talent Group", goal: "deciding whether to sign", manager: true })).toBe(
      "Riley Moreau is deciding whether to sign with Starpath Talent Group and wants to hear from a client.",
    );
  });

  it("start page kind from the query", () => {
    expect(kindFromParam(undefined)).toBe("brand");
    expect(kindFromParam("manager")).toBe("manager");
    expect(kindFromParam(["manager"])).toBe("brand");
    expect(kindFromParam("other")).toBe("brand");
  });

  it("no em dashes in any of it", () => {
    const all = [
      briefTitle("A", "manager"),
      offerCheckIntro("manager"),
      offerCheckingLine("manager"),
      noAnswersYet("manager"),
      mutualAskLine({ requester: "A", brand: "B", goal: "c", manager: true }),
    ];
    for (const s of all) expect(s).not.toMatch(/—/);
  });
});
