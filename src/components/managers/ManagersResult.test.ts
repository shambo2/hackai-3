import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FindManagersResponseSchema, type CitationSource, type FindManagersResponse } from "@/lib/api/contracts";
import { FIND_MANAGERS_FIXTURE } from "@/lib/client/managers-fixture";
import { byNumber, managerGist, messageParagraphs, shareValue, nextStepLine, numberSources, sharedSourcesLabel, sharedStatSources, splitLastWord } from "@/lib/client/managers";
import { MANAGER_START_HREF, ManagersResult } from "./ManagersResult";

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
    expect(t).toContain("17%");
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
    d.managers[0].referral!.intro = {
      subject: "Quick intro to Leah?",
      body: "Hi Tamsin, could you introduce me to Leah?",
      citations: ["ans_mgr_bright_1"],
    };
    const html = render(d);
    expect(text(html)).toContain("Hi Tamsin, could you introduce me to Leah?");
    expect(text(html)).toContain("Copy the message");
    expect(render(FIND_MANAGERS_FIXTURE)).not.toContain("Copy the message");
  });

  it("the referral message carries no source marks, never scrolls, and keeps the sign-off on its own line", () => {
    const d = clone();
    d.managers[0].referral!.intro = {
      subject: "Intro to Leah?",
      body: "Hi Tamsin, could you pass this to Leah? Thanks either way.\n\nRiley",
      // A source only the message cites: it must get no mark and no number.
      citations: ["ans_only_in_message"],
    };
    const html = render(d);
    const msg = html.slice(html.indexOf('aria-label="Referral message"'));
    const box = msg.slice(0, msg.indexOf("</section>"));
    expect(box).not.toContain('aria-label="Source');
    expect(box).not.toMatch(/overflow-y-auto|max-h-/);
    expect(box).toContain(">Riley</p>");
    expect(box).toContain(">Hi Tamsin, could you pass this to Leah? Thanks either way.</p>");
    expect(numberSources(d).numberOf.has("ans_only_in_message")).toBe(false);
  });

  it("shows the marks on a line in ascending number order", () => {
    const d = clone();
    const pick = d.managers[0];
    // The happy-client line cites 3 then 1: it must read "1 3".
    pick.happyClient!.answerIds = ["ans_mgr_bright_3", "ans_mgr_bright_1"];
    const html = render(d);
    const line = html.slice(html.indexOf("Leah Ferreira would sign with"));
    const nums = [...line.slice(0, line.indexOf("</p>")).matchAll(/aria-label="Source (\d+):/g)].map((m) => Number(m[1]));
    expect(nums.length).toBe(2);
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
  });

  it("messageParagraphs splits at blank lines and drops empty ones; byNumber sorts by page number", () => {
    expect(messageParagraphs("Hi.\n\nRiley")).toEqual(["Hi.", "Riley"]);
    expect(messageParagraphs("One line\nstill one\n \n\nRiley\n")).toEqual(["One line\nstill one", "Riley"]);
    const numberOf = new Map([
      ["a", 4],
      ["b", 2],
      ["c", 1],
    ]);
    expect(byNumber([{ id: "a" }, { id: "x" }, { id: "b" }, { id: "c" }], numberOf).map((s) => s.id)).toEqual(["c", "b", "a", "x"]);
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
    // 4-node path: You -> Riley -> Tamsin -> Leah names every hop, like the note does.
    const [you, tamsin, leah] = m.referral!.hops;
    const riley = { ...tamsin, name: "Riley Okafor" };
    m.referral!.hops = [you, riley, tamsin, leah];
    expect(nextStepLine(m)).toBe("Ask Riley Okafor to pass your note to Tamsin Reid, who knows Leah Ferreira.");
    m.referral!.hops = [you, tamsin, leah];
    m.referral!.hops = [m.referral!.hops[0], m.referral!.hops[2]];
    expect(nextStepLine(m)).toBe("Ask Leah Ferreira what it is like to work with Brightline Creator Management.");
    m.referral = null;
    expect(nextStepLine(m)).toBeNull();
  });

  it("one-line gist leaves out what no answer said", () => {
    const [, harbor, star] = FIND_MANAGERS_FIXTURE.managers;
    expect(managerGist(harbor)).toBe("22% cut · 0 of 1 would sign again");
    // Out of clients who answered: one said no, one was unsure -> "0 of 2", not "0 of 1".
    expect(managerGist(star)).toBe("30% cut · 0 of 2 would sign again · 0 of 2 got paid deals");
  });

  it("counts out of clients who answered; no answer leaves the number out", () => {
    const star = clone().managers[2];
    expect(shareValue(star.dealsCameIn)).toBe("0 of 2");
    star.dealsCameIn = { ...star.dealsCameIn, answered: 0 };
    expect(shareValue(star.dealsCameIn)).toBeNull();
    expect(managerGist(star)).toBe("30% cut · 0 of 2 would sign again");
    // A response from before `answered` existed still reads from total.
    const legacy: Partial<typeof star.signAgain> = { ...star.signAgain };
    delete legacy.answered;
    expect(shareValue(legacy as typeof star.signAgain)).toBe("0 of 2");
    // Starpath as the pick: "0 of 2 clients" under Got paid deals.
    const d = clone();
    d.pickManagerId = d.managers[2].managerId;
    expect(text(render(d))).toMatch(/Got paid deals 0 of 2 clients/);
  });

  it("numbers only what the page marks", () => {
    const n = numberSources(FIND_MANAGERS_FIXTURE).numberOf;
    expect(n.get("ans_mgr_bright_1")).toBe(1);
    expect(n.get("ev_mgr_bright_3")).toBe(4);
    expect(n.has("ans_mgr_harbor_1")).toBe(false);
    expect(n.get("ans_mgr_star_1")).toBe(7);
  });
});

describe("find managers page: layout and citation fixes", () => {
  it("shows one source row when the three stats cite the same answers", () => {
    const html = render(FIND_MANAGERS_FIXTURE);
    const pickHtml = html.slice(0, html.indexOf("Other managers"));
    expect(pickHtml).toContain("data-shared-sources");
    expect(text(pickHtml)).toContain("From 3 client answers");
    // Each of the three answers is marked once in the pick's stats area, not three times.
    const stats = pickHtml.slice(pickHtml.indexOf("Average cut"), pickHtml.indexOf("data-shared-sources"));
    expect(stats).not.toContain("Source 1:");
    const rowStart = pickHtml.indexOf("data-shared-sources");
    const row = pickHtml.slice(rowStart, pickHtml.indexOf("</p>", rowStart));
    expect(row.match(/aria-label="Source 1:/g)?.length).toBe(1);
  });

  it("keeps per-stat marks when the stats cite different answers", () => {
    const d = clone();
    d.managers[0].dealsCameIn.answerIds = ["ans_mgr_bright_1"];
    expect(sharedStatSources(d.managers[0])).toBeNull();
    const html = render(d);
    expect(html).not.toContain("data-shared-sources");
    expect(text(html)).not.toContain("From 3 client answers");
  });

  it("stacks the stats in one column on a phone, three across from sm up", () => {
    const html = render(FIND_MANAGERS_FIXTURE);
    expect(html).toContain("grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3");
  });

  it("keeps the last word with its citation marks", () => {
    const html = render(FIND_MANAGERS_FIXTURE);
    // "6.2K." and its mark share one nowrap span; so does "again." on the happy client line.
    expect(html).toMatch(/<span class="whitespace-nowrap"><span>6\.2K\.<\/span><span[^>]*>/);
    expect(html).toMatch(/<span class="whitespace-nowrap"><span>again\.<\/span><span[^>]*>/);
    // A red flag's last word keeps its mark too ("found [7]" never splits), words in red, marks not.
    expect(html).toMatch(/<span class="whitespace-nowrap"><span class="text-danger">fee<\/span><span[^>]*>/);
  });

  it("the empty state links to a manager check", () => {
    const html = render({ ...clone(), managers: [], pickManagerId: null });
    expect(html).toContain(`href="${MANAGER_START_HREF}"`);
    expect(text(html)).toContain("Check a manager");
    expect(MANAGER_START_HREF).toBe("/?kind=manager");
  });

  it("helpers", () => {
    expect(sharedStatSources(FIND_MANAGERS_FIXTURE.managers[0])).toHaveLength(3);
    expect(sharedStatSources(FIND_MANAGERS_FIXTURE.managers[1])).toBeNull();
    expect(sharedSourcesLabel(1)).toBe("From 1 client answer");
    expect(sharedSourcesLabel(3)).toBe("From 3 client answers");
    expect(splitLastWord("You have 6.2K.")).toEqual({ head: "You have ", last: "6.2K." });
    expect(splitLastWord("one")).toEqual({ head: "", last: "one" });
    expect(splitLastWord("Hi\nthere friend ")).toEqual({ head: "Hi\nthere ", last: "friend" });
  });
});

describe("server-resolved sources", () => {
  it("uses response.sources by id and falls back to the generic label", () => {
    const d = clone() as FindManagersResponse & { sources?: CitationSource[] };
    d.sources = [
      { id: "ans_mgr_bright_1", kind: "answer", label: "Answer from Leah F.", excerpt: "Cut: 15-19% · Contract: 6 months · Would sign again: yes · Got paid deals: yes" },
    ];
    const html = render(d);
    expect(html).toContain("Source 1: Answer from Leah F.");
    // An id the server did not resolve keeps the generic label.
    expect(html).toContain("Answer from a client of Brightline Creator Management");
    // Readiness citations keep their own label when the server sent none.
    expect(html).toContain("Source 4: Contract with Brightline Creator Management");
    // No sources at all: unchanged.
    expect(render(clone())).toContain('aria-label="Source 1: Answer from a client of Brightline Creator Management"');
  });
});
