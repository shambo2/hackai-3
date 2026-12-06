import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FindManagersResponseSchema, type FindManagersResponse } from "@/lib/api/contracts";
import { FIND_MANAGERS_FIXTURE } from "@/lib/client/managers-fixture";
import { managerGist, nextStepLine, numberSources } from "@/lib/client/managers";
import { ManagersResult } from "./ManagersResult";

const render = (data: FindManagersResponse) => renderToStaticMarkup(h(ManagersResult, { data }));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const clone = (): FindManagersResponse => structuredClone(FIND_MANAGERS_FIXTURE);

describe("find managers page", () => {
  it("the fixture matches the API contract", () => {
    expect(FindManagersResponseSchema.safeParse(FIND_MANAGERS_FIXTURE).success).toBe(true);
  });

  it("leads with the pick: name, plain numbers, readiness line and the referral path", () => {
    const t = text(render(FIND_MANAGERS_FIXTURE));
    expect(t).toContain("Brightline Creator Management");
    expect(t).toContain("17.5%");
    expect(t).toMatch(/Would sign again 3 of 3 clients/);
    expect(t).toMatch(/Got paid deals 3 of 3 clients/);
    expect(t).toContain("Clients like you signed at 3.9K-7.4K followers. You have 6.2K.");
    expect(t).toContain("Ask Tamsin Reid to introduce you to Leah Ferreira.");
    // The chain: You, then the friend, then the client.
    const order = ["You", "Tamsin Reid", "Leah Ferreira"].map((n) => t.indexOf(n));
    expect(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1]))).toBe(true);
    // The pick comes before the other managers.
    expect(t.indexOf("Brightline")).toBeLessThan(t.indexOf("Starpath Talent Group"));
  });

  it("cites numbers with CitationMarks, numbered in page order without gaps", () => {
    const html = render(FIND_MANAGERS_FIXTURE);
    expect(html).toContain('aria-label="Source 4: Contract with Brightline Creator Management"');
    const nums = [...html.matchAll(/aria-label="Source (\d+):/g)].map((m) => Number(m[1]));
    const distinct = [...new Set(nums)].sort((a, b) => a - b);
    expect(distinct).toEqual(distinct.map((_, i) => i + 1));
  });

  it("shows Starpath's red flags as a warning, in red only there", () => {
    const html = render(FIND_MANAGERS_FIXTURE);
    const star = html.slice(html.indexOf('data-manager="br_mgr_starpath"'));
    expect(text(star)).toContain("Clients reported problems");
    expect(text(star)).toContain("Charged an upfront fee");
    expect(star).toContain("text-danger");
    const pick = html.slice(0, html.indexOf("Other managers"));
    expect(pick).not.toContain("text-danger");
  });

  it("renders nothing for a null intro and a drafted intro when present", () => {
    expect(render(FIND_MANAGERS_FIXTURE)).not.toContain("well");
    const d = clone();
    // citations: the shape backend-data is adding ({subject, body, citations}).
    d.managers[0].referral!.intro = Object.assign(
      { subject: "Quick intro to Leah?", body: "Hi Tamsin, could you introduce me to Leah?" },
      { citations: [{ id: "ans_mgr_bright_1", kind: "answer" as const, label: "Leah's answer" }] },
    );
    const html = render(d);
    expect(text(html)).toContain("Hi Tamsin, could you introduce me to Leah?");
    expect(text(html)).toContain("Copy the message");
    expect(html).toContain('aria-label="Source 1: Leah&#x27;s answer"');
    expect(render(FIND_MANAGERS_FIXTURE)).not.toContain("Copy the message");
  });

  it("drops the readiness line when it is null", () => {
    const d = clone();
    d.managers[0].readiness = null;
    const t = text(render(d));
    expect(t).not.toContain("signed at");
    expect(t).toContain("Brightline Creator Management");
  });

  it("empty and no-pick states", () => {
    const empty = { ...clone(), managers: [], pickManagerId: null };
    expect(text(render(empty))).toContain("No managers to suggest yet");
    const noPick = { ...clone(), pickManagerId: null };
    const t = text(render(noPick));
    expect(t).toContain("No warm path to a manager yet");
    expect(t).toContain("Brightline Creator Management");
  });
});

describe("manager helpers", () => {
  it("next step per path length", () => {
    const m = clone().managers[0];
    expect(nextStepLine(m)).toBe("Ask Tamsin Reid to introduce you to Leah Ferreira.");
    m.referral!.hops = [m.referral!.hops[0], m.referral!.hops[2]];
    expect(nextStepLine(m)).toBe("Ask Leah Ferreira what it is like to work with Brightline Creator Management.");
    m.referral = null;
    expect(nextStepLine(m)).toBeNull();
  });

  it("one-line gist leaves out what no answer said", () => {
    const [, harbor, star] = FIND_MANAGERS_FIXTURE.managers;
    expect(managerGist(harbor)).toBe("22.5% cut · 0 of 1 would sign again");
    expect(managerGist(star)).toBe("30% cut · 0 of 2 would sign again · 0 of 1 got paid deals");
  });

  it("numbers only what the page marks", () => {
    const n = numberSources(FIND_MANAGERS_FIXTURE).numberOf;
    expect(n.get("ans_mgr_bright_1")).toBe(1);
    expect(n.get("ev_mgr_bright_3")).toBe(4);
    expect(n.has("ans_mgr_harbor_1")).toBe(false);
    expect(n.get("ans_mgr_star_1")).toBe(7);
  });
});
