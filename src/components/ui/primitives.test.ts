import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AnswerCard,
  Avatar,
  BriefItem,
  Button,
  CitationMark,
  EmptyState,
  ErrorState,
  EvidenceChip,
  FeedItem,
  FlagRow,
  sortClaims,
  LiveIndicator,
  PathTrail,
  QuestionGroup,
  QuestionOption,
  Stat,
  StatusPill,
  TieBadge,
  Disclosure,
  Select,
  TextArea,
  TextField,
  avatarHue,
  formatAge,
  initials,
  isLatePayment,
  parseNetTerms,
  claimTag,
  Card,
  Panel,
  Theme,
} from "./index";
import type { BriefItemProps } from "./Brief";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("primitives render", () => {
  it("Button: loading disables and marks busy; tap size is 56px", () => {
    const out = html(h(Button, { loading: true, loadingLabel: "Sending", size: "tap" }, "Send"));
    expect(out).toContain("disabled");
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("Sending");
    expect(out).toContain("min-h-14");
  });

  it("StatusPill: always prints a word, not colour alone", () => {
    for (const status of ["pending", "forwarded", "answered", "stalled", "rerouted"] as const) {
      const out = html(h(StatusPill, { status }));
      expect(out).toMatch(/>(Pending|Forwarded|Answered|Stalled|Rerouted)</);
      expect(out).toContain(`var(--route-${status})`);
    }
    expect(html(h(StatusPill, { kind: "claim", status: "contradicted" }))).toContain("Contradicted");
  });

  it("EvidenceChip: type label, age and strength meter", () => {
    const out = html(h(EvidenceChip, { type: "invoice", ageDays: 120, score: 0.9 }));
    expect(out).toContain("Invoice");
    expect(out).toContain("4mo");
    expect(out).toContain("Strength 4 of 4");
  });

  it("TieBadge maps underscores to the css token", () => {
    expect(html(h(TieBadge, { type: "shared_buyers" }))).toContain("var(--tie-shared-buyers)");
  });

  it("Avatar: initials and a stable colour", () => {
    expect(initials("Sam Okafor")).toBe("SO");
    expect(initials("@rin")).toBe("RI");
    expect(initials("Alexandria Konstantinopoulou-Whitfield 🌞")).toBe("AW");
    expect(initials("🌞")).toBe("?");
    expect(avatarHue("sam")).toBe(avatarHue("sam"));
    expect(html(h(Avatar, { name: "Sam Okafor" }))).toContain('aria-label="Sam Okafor"');
  });

  it("formatAge buckets", () => {
    expect(formatAge(0)).toBe("today");
    expect(formatAge(5)).toBe("5d");
    expect(formatAge(21)).toBe("3w");
    expect(formatAge(400)).toBe("1.1y");
  });

  it("CitationMark renders an accessible trigger, closed, with a >= 44px hit area", () => {
    const out = html(h(CitationMark, { source: { id: "ans_7", kind: "answer", author: "Sam" }, index: 1 }));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("Source 1: Answer from Sam");
    expect(out).toContain('data-state="closed"');
    expect(out).not.toContain('role="tooltip"');
    expect(out).toContain("after:w-[max(44px,100%)]");
    expect(out).toContain("var(--fs-cite)");
  });

  it("TieBadge never truncates the tie strength and says it in words, not percent", () => {
    const out = html(h(TieBadge, { type: "met", weight: 0.8 }));
    expect(out).toContain('<span class="min-w-0 truncate">Met in person</span><span class="tabular shrink-0"><span aria-hidden="true" class="mr-1.5">·</span>strong tie</span>');
    expect(out).not.toContain("80%");
    expect(html(h(TieBadge, { type: "community", weight: 0.5 }))).toContain("medium tie");
    expect(html(h(TieBadge, { type: "contact", weight: 0.3 }))).toContain("weak tie");
    expect(out).not.toContain("opacity");
  });

  it("Stat: values never truncate and a qualifier pairs colour with icon + word", () => {
    const out = html(h(Stat, { label: "Days to pay", value: "60", unit: "days", tone: "danger", qualifier: { icon: "clock", label: "late" } }));
    expect(out).toContain('<span class="whitespace-nowrap">60</span>');
    expect(out).toContain("late");
    expect(out).not.toContain("truncate");
  });

  it("FeedItem: long names truncate with a title; time never shrinks", () => {
    const name = "Maximiliana_DeLaCruzVillanueva_Studios";
    const out = html(h(FeedItem, { name, action: "answered", time: "now" }));
    expect(out).toContain(`title="${name}"`);
    expect(out).toMatch(/min-w-0 max-w-full truncate/);
    expect(out).toMatch(/shrink-0 whitespace-nowrap[^"]*">now</);
  });

  it("FeedItem icon (new connection): an icon tile in the avatar's place, no initials, still glides in", () => {
    const out = html(h(FeedItem, { name: "New connection", icon: "link", time: "now", fresh: true }, "You and Ravi Menon share 15 buyers."));
    expect(out).toContain("size-9");
    expect(out).toContain("<svg");
    expect(out).not.toMatch(/>NC</);
    expect(out).toContain("motion-arrive");
    expect(out).toContain("data-glide-anchor");
    expect(out).toContain("New connection");
    expect(out).toContain("share 15 buyers");
  });

  it("LiveIndicator: AA text colour, reduced-motion-safe pulse", () => {
    const live = html(h(LiveIndicator, { state: "live" }));
    expect(live).toContain("color:var(--accent-text)");
    const connecting = html(h(LiveIndicator, { state: "connecting" }));
    expect(connecting).toContain("motion-pulse");
    expect(connecting).not.toContain("animate-pulse");
  });

  it("Button sm keeps a 44px hit area", () => {
    expect(html(h(Button, { size: "sm" }, "Retry"))).toContain("after:h-11");
  });

  it("BriefItem renders each citation", () => {
    const out = html(
      h(BriefItem, {
        kind: "ask_for",
        citations: [
          { id: "ans_7", kind: "answer" },
          { id: "ev_14", kind: "invoice" },
        ],
        children: "Ask for $1,800",
      }),
    );
    expect(out).toContain("Ask for");
    expect(out.match(/aria-expanded/g)).toHaveLength(2);
  });

  it("the brief is neutral: grey kind captions, grey citation chips, no category colour", () => {
    const cites = [
      { id: "ans_7", kind: "answer" as const },
      { id: "ev_14", kind: "invoice" as const },
    ] as const;
    for (const kind of ["ask_for", "avoid", "contact", "red_flag"] as const)
      for (const density of ["full", "compact"] as const) {
        const out = html(h(BriefItem, { kind, citations: cites, density, children: "x" }));
        expect(out, `${kind} ${density}`).toContain("text-ink-muted");
        expect(out, `${kind} ${density}`).not.toMatch(/--success|--info|--danger|--cat-|--evidence-/);
      }
    const mark = html(h(CitationMark, { source: { id: "ev_1", kind: "post" }, index: 2 }));
    expect(mark).toContain("text-ink-muted");
    expect(mark).toContain("hover:text-ink");
    expect(mark).not.toContain("--evidence-");
  });

  it("citation groups never split across lines; a compact red flag gets a third line", () => {
    const cites = [
      { id: "ans_1", kind: "answer" as const },
      { id: "ans_5", kind: "answer" as const },
      { id: "ev_6", kind: "invoice" as const },
    ] as const;
    const full = html(h(BriefItem, { kind: "avoid", citations: cites, children: "Avoid the agency." }));
    const group = full.slice(full.indexOf('<span class="whitespace-nowrap">'));
    expect(group.match(/aria-expanded/g)).toHaveLength(3);
    const flag = html(h(FlagRow, { claim: "Net-15", status: "unverified", reason: "Paid late.", citations: [...cites] }));
    expect(flag).toContain('<span class="whitespace-nowrap">');
    const red = html(h(BriefItem, { kind: "red_flag", citations: cites, density: "compact", children: "Conflict" }));
    expect(red).toContain("line-clamp-3");
    expect(red).not.toContain("line-clamp-2");
    const ask = html(h(BriefItem, { kind: "ask_for", citations: cites, density: "compact", children: "Ask" }));
    expect(ask).toContain("line-clamp-2");
  });

  it("FlagRow: a contradicted row looks like every other row; only the red pill carries the alarm", () => {
    for (const density of ["full", "compact"] as const) {
      const bad = html(h(FlagRow, { claim: "Fee", status: "contradicted", reason: "No fees", density }));
      const ok = html(h(FlagRow, { claim: "Fee", status: "consistent", reason: "No fees", density }));
      expect(bad).not.toContain("--danger");
      const rowClass = (s: string) => s.match(/<li class="([^"]*)"/)?.[1];
      expect(rowClass(bad)).toBe(rowClass(ok));
      expect(bad).toContain("color:var(--claim-contradicted)");
    }
  });

  it("BriefItem never renders an uncited line (F9)", () => {
    // Compile-time: an empty citations array is a type error.
    // @ts-expect-error citations must be a non-empty tuple
    const uncited: BriefItemProps = { kind: "ask_for", citations: [], children: "Ask for $1,800" };
    // Runtime: data that bypassed the types still renders nothing.
    expect(html(h(BriefItem, uncited))).toBe("");
    expect(html(h(BriefItem, { ...uncited, citations: undefined as unknown as BriefItemProps["citations"] }))).toBe("");
  });

  it("FlagRow compact: pill first; a contradicted claim leads with its reason (wraps to 2 lines), the claim one tap away", () => {
    const cites = [{ id: "ans_b", kind: "answer" as const, label: "Judge B" }];
    const out = html(h(FlagRow, { claim: "A $149 starter-kit fee is required upfront", status: "contradicted", reason: "Lumen never charges creators.", citations: cites, density: "compact" }));
    expect(out).toContain('data-density="compact"');
    expect(out).toContain("min-h-10");
    expect(out).toMatch(/<summary[^>]*min-h-9/);
    expect(out).toMatch(/title="[^"]*starter-kit fee[^"]*Contradicted[^"]*never charges/);
    // The reason wraps to two lines at 1280 x 720 instead of cutting off; open shows it all.
    expect(out).toContain("line-clamp-2");
    expect(out).toContain("group-open:line-clamp-none");
    expect(out).not.toContain("truncate");
    expect(out).not.toContain("opacity");
    // Order: pill, then the reason on the line, then the claim (inside the disclosure), citation last.
    const summaryTag = out.indexOf("<summary");
    const summary = out.slice(out.indexOf(">", summaryTag) + 1, out.indexOf("</summary>"));
    expect(summary).toContain("Lumen never charges creators.");
    expect(summary).not.toContain("starter-kit");
    expect(out.indexOf("Contradicted")).toBeLessThan(out.indexOf("never charges"));
    expect(out.indexOf("never charges")).toBeLessThan(out.indexOf("Claim: "));
    expect(out.lastIndexOf("starter-kit")).toBeLessThan(out.lastIndexOf("Source"));
    // Other statuses keep the claim on the line.
    const unv = html(h(FlagRow, { claim: "Pays $2,500", status: "unverified", reason: "Insiders said $1,800.", density: "compact" }));
    expect(unv.slice(unv.indexOf("<summary"), unv.indexOf("</summary>"))).toContain("Pays $2,500");
    // ...on one line, truncated.
    expect(unv).toContain("truncate");
    expect(unv).toContain("group-open:whitespace-normal");
  });

  it("BriefItem compact: kind, text wrapping to 2 lines (never cut at 1) and visible citations", () => {
    const cites = [{ id: "ans_b", kind: "answer" as const, label: "Judge B" }] as const;
    const out = html(h(BriefItem, { kind: "ask_for", citations: cites, density: "compact", children: "Ask for $1,800 for one reel" }));
    expect(out).toContain('data-density="compact"');
    expect(out).toContain("Ask for");
    expect(out).toContain('title="Ask for $1,800 for one reel"');
    expect(out).toContain("line-clamp-2");
    expect(out).toContain("group-open:line-clamp-none");
    expect(out).not.toContain("truncate");
    expect(out).toContain("Source");
    expect(html(h(BriefItem, { kind: "ask_for", citations: [] as unknown as typeof cites, density: "compact", children: "x" }))).toBe("");
  });

  it("sortClaims: contradicted, unverified, consistent; stable within a status", () => {
    const flags = [
      { id: "1", status: "consistent" as const },
      { id: "2", status: "unverified" as const },
      { id: "3", status: "contradicted" as const },
      { id: "4", status: "unverified" as const },
      { id: "5", status: "contradicted" as const },
    ];
    expect(sortClaims(flags).map((f) => f.id)).toEqual(["3", "5", "2", "4", "1"]);
  });

  it("FlagRow shows claim status in words", () => {
    expect(html(h(FlagRow, { claim: "Pay a fee", status: "contradicted" }))).toContain("Contradicted");
  });

  it("BriefItem and FlagRow show global citation numbers when given", () => {
    const cites = [
      { id: "ans_7", kind: "answer" as const },
      { id: "ev_14", kind: "invoice" as const },
    ] as const;
    const item = html(h(BriefItem, { kind: "ask_for", citations: [...cites], citationNumbers: [3, 1], children: "x" }));
    expect(item.indexOf(">3<")).toBeGreaterThan(-1);
    expect(item.indexOf(">3<")).toBeLessThan(item.indexOf(">1<"));
    const flag = html(h(FlagRow, { claim: "Fee", status: "contradicted", reason: "No fees", citations: [...cites], citationNumbers: [4, 2] }));
    expect(flag).toContain(">4<");
    expect(flag).toContain(">2<");
  });

  it("AnswerCard flags late payment in words and never truncates numbers", () => {
    const out = html(h(AnswerCard, { answerId: "ans_3", rate: "$1,800", daysToPay: 97, contact: "Brand-Partnerships-Team" }));
    expect(out).toContain("text-danger");
    expect(out).toContain("late");
    expect(out).toContain("<span>$1,800</span>");
    expect(out).not.toMatch(/truncate[^"]*"><span>\$1,800/);
    // "Ask for" is free text: its own full-width row, wrapping, never cut to "Dana…".
    expect(out).toMatch(/basis-full[^>]*><p[^>]*>Ask for<\/p><p class="[^"]*break-words[^"]*">Brand-Partnerships-Team<\/p>/);
    expect(out).not.toContain("truncate\">Brand");
    expect(html(h(AnswerCard, { answerId: "ans_3", loading: true }))).toContain('aria-busy="true"');
  });

  it("late pay is judged against stated terms: net-60 paid in 60 days is on time, 97 days is late", () => {
    const label = "46-75 days (net-60)";
    expect(parseNetTerms(label)).toBe(60);
    expect(parseNetTerms("Net 30")).toBe(30);
    expect(parseNetTerms("75+ days")).toBeUndefined();
    expect(parseNetTerms("internet-90")).toBeUndefined();
    expect(isLatePayment(60, label)).toBe(false);
    expect(isLatePayment(61, label)).toBe(true);
    expect(isLatePayment(97, label)).toBe(true);
    // No terms stated: 75-day threshold.
    expect(isLatePayment(60)).toBe(false);
    expect(isLatePayment(75, null)).toBe(false);
    expect(isLatePayment(97)).toBe(true);
    expect(isLatePayment(undefined)).toBe(false);

    const onTime = html(h(AnswerCard, { answerId: "ans_judgeB", rate: "$1,800", daysToPay: 60, daysToPayLabel: label }));
    expect(onTime).not.toContain("text-danger");
    expect(onTime).not.toMatch(/>late</);
    expect(onTime).toContain("on net-60");
    const lateCard = html(h(AnswerCard, { answerId: "ans_seed_late", rate: "$900", daysToPay: 97 }));
    expect(lateCard).toContain("text-danger");
    expect(lateCard).toMatch(/late<\/span>/);
  });

  it("TextField wires label, hint, error and counter; 48px+ targets", () => {
    const plain = html(h(TextField, { id: "goal", label: "Your goal", hint: "One line", value: "abc", maxLength: 10, showCount: true, onChange: () => {} }));
    expect(plain).toContain('for="goal"');
    expect(plain).toContain('aria-describedby="goal-hint goal-count"');
    expect(plain).toContain("h-12");
    expect(plain).toContain("3 / 10");
    expect(html(h(TextField, { id: "b", label: "Brand", size: "lg" }))).toContain("h-14");

    const bad = html(h(TextField, { id: "s", label: "Secret", error: "Wrong" }));
    expect(bad).toContain('aria-invalid="true"');
    expect(bad).toContain('role="alert"');
    expect(bad).toContain('aria-describedby="s-error"');
  });

  it("TextArea counter in near mode appears only past 80% of maxLength", () => {
    const quiet = html(h(TextArea, { id: "n", label: "Note", defaultValue: "short", maxLength: 100, showCount: "near" }));
    expect(quiet).not.toContain("n-count");
    const near = html(h(TextArea, { id: "n", label: "Note", defaultValue: "x".repeat(90), maxLength: 100, showCount: "near" }));
    expect(near).toContain('id="n-count"');
    expect(near).toContain("min-h-28");
    const full = html(h(TextArea, { id: "n", label: "Note", defaultValue: "x".repeat(100), maxLength: 100, showCount: true }));
    expect(full).toContain("limit reached");
  });

  it("Select renders a native select with chevron, placeholder and error", () => {
    const out = html(
      h(Select, { id: "sp", label: "Speed", placeholder: "Pick one", defaultValue: "", error: "Pick one", options: [{ value: 1, label: "1x" }, { value: 2, label: "2x" }] }),
    );
    expect(out).toContain("<select");
    expect(out).toContain("appearance-none");
    expect(out).toContain('<option value="" disabled="" selected="">Pick one</option>');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('d="m6 9 6 6 6-6"');
  });

  it("Disclosure uses native details with a 48px summary", () => {
    const out = html(h(Disclosure, { summary: "See the message", children: "Body" }));
    expect(out).toContain("<details");
    expect(out).toContain("min-h-12");
    expect(out).toContain('d="m9 6 6 6-6 6"');
  });

  it("Stat: loading, empty and value", () => {
    expect(html(h(Stat, { label: "Rate", loading: true }))).toContain("skeleton");
    expect(html(h(Stat, { label: "Rate", emptyText: "Not yet" }))).toContain("Not yet");
    expect(html(h(Stat, { label: "Rate", value: "$1,800" }))).toContain("tabular");
  });

  it("QuestionOption is a native radio inside a label", () => {
    const out = html(h(QuestionOption, { name: "q", value: "a", label: "A" }));
    expect(out).toContain('type="radio"');
    expect(out).toMatch(/^<label/);
  });

  it("QuestionGroup: options sit in one grouped card, rows split by inset hairlines", () => {
    const out = html(
      h(QuestionGroup, {
        legend: "Rate?",
        children: [h(QuestionOption, { key: "a", name: "q", value: "a", label: "A" }), h(QuestionOption, { key: "b", name: "q", value: "b", label: "B" })],
      }),
    );
    expect(out).toContain("plate-strong");
    expect(out).toContain("rounded-xl");
    expect(out).toContain("not-first:before:bg-divider");
    expect(out).toContain("min-h-14");
    expect(out.match(/type="radio"/g)).toHaveLength(2);
    // A long unbroken label (an email) wraps instead of widening the card past a 375px screen.
    expect(out).toMatch(/<fieldset class="[^"]*min-w-0/);
  });

  it("QuestionOption: long labels wrap anywhere; the picked check fills in the primary ink, not the light accent", () => {
    const out = html(h(QuestionOption, { name: "q", value: "a", label: "averyveryverylongname@exampledomain.test", hint: "x" }));
    expect(out.match(/\[overflow-wrap:anywhere\]/g)?.length).toBe(2);
    expect(out).toContain("peer-checked:bg-[var(--primary-ink)]");
    expect(out).not.toContain("peer-checked:bg-accent");
  });

  it("Button primary is the clear glass class; secondary and ghost are not", () => {
    expect(html(h(Button, { variant: "primary" }, "Go"))).toContain("btn-primary");
    expect(html(h(Button, { variant: "secondary" }, "Go"))).not.toContain("btn-primary");
    expect(html(h(Button, { variant: "ghost" }, "Go"))).not.toContain("btn-primary");
    expect(html(h(Button, { size: "tap" }, "Go"))).toContain("min-h-14");
  });

  it("Panel: a hairline under a title, none under the quiet xs label", () => {
    expect(html(h(Panel, { title: "Your brief", tone: "plain" }, "x"))).toContain("border-divider");
    expect(html(h(Panel, { title: "Answers", tone: "plain", titleSize: "xs" }, "x"))).not.toContain("border-divider");
    expect(html(h(Panel, { title: "Now" }, "x"))).toContain("-mx-4");
  });

  it("PathTrail: only forwarded glows; long names truncate with a title", () => {
    const hops = [{ id: "a", name: "Ava", tie: "met" as const }, { id: "b", name: "Alexandria Konstantinopoulou-Whitfield 🌞" }];
    expect(html(h(PathTrail, { status: "pending", hops }))).not.toContain("0 0 16px");
    expect(html(h(PathTrail, { status: "forwarded", hops }))).toContain("0 0 16px");
    expect(html(h(PathTrail, { status: "forwarded", hops }))).toContain('title="Alexandria Konstantinopoulou-Whitfield 🌞"');
  });

  it("PathTrail horizontal: centre-to-centre connectors and untruncated tie badges in their own row", () => {
    const hops = [
      { id: "a", name: "Ava", tie: "community" as const, tieWeight: 0.72 },
      { id: "b", name: "Judge A", tie: "shared_buyers" as const, tieWeight: 0.61 },
      { id: "c", name: "Sam" },
    ];
    const out = html(h(PathTrail, { status: "forwarded", orientation: "horizontal", hops }));
    expect(out).toContain("left:calc(var(--hop) / 2 + 0 * (100% - var(--hop)) / 2)");
    expect(out).toContain("left:calc(var(--hop) / 2 + 0.5 * (100% - var(--hop)) / 2)");
    expect(out).toContain("w-max min-w-max");
    expect(out).toContain('<span class="whitespace-nowrap @max-[26rem]:sr-only">Community</span><span class="tabular shrink-0"><span aria-hidden="true" class="mr-1.5 @max-[26rem]:sr-only">·</span>medium tie</span>');
  });

  it("PathTrail responsive switches on its own container width", () => {
    const out = html(h(PathTrail, { status: "answered", hops: [{ id: "a", name: "Ava", tie: "met" }, { id: "b", name: "Sam" }] }));
    expect(out).toContain("@min-[30rem]:hidden");
    expect(out).toContain("hidden @min-[30rem]:block");
  });

  it("PathTrail labels the whole path for screen readers", () => {
    const out = html(h(PathTrail, { status: "stalled", hops: [{ id: "a", name: "Ava", tie: "met" }, { id: "b", name: "Sam" }] }));
    expect(out).toContain("Path: Ava to Sam. Status stalled.");
    expect(out).toContain('data-line="dashed"');
    expect(out).toContain("10px");
    // Text and pill stay full strength; only avatars and the line desaturate.
    expect(out).not.toMatch(/<figure[^>]*motion-stall/);
    expect(out).not.toContain("opacity");
  });

  it("Empty and Error states render; error is an alert", () => {
    expect(html(h(EmptyState, { title: "No insiders yet" }))).toContain("No insiders yet");
    expect(html(h(ErrorState, { title: "Lost connection" }))).toContain('role="alert"');
  });

  it("claimTag names each demo claim in 2-3 words, fee before rate, with a plain fallback", () => {
    expect(claimTag("Sender is Lumen's official partner, writing from lumen-skincare-partners.example")).toBe("Sender");
    expect(claimTag("A $149 starter-kit fee is required upfront")).toBe("Upfront fee");
    expect(claimTag("Paid net-15")).toBe("Pay terms");
    expect(claimTag("Pays $2,500 for one reel")).toBe("Rate");
    expect(claimTag("Dana on the Lumen team approved you personally")).toBe("Approval");
    expect(claimTag("The offer expires in 24 hours")).toBe("Deadline");
    expect(claimTag("Exclusive for 6 months")).toBe("Exclusivity");
    expect(claimTag("The brand ships product samples")).toBe("Brand ships");
  });

  it("compact contradicted claim leads with its topic tag, then the reason; other rows show the claim", () => {
    const bad = html(h(FlagRow, { claim: "Paid net-15", status: "contradicted", reason: "Insiders were paid in 58 and 97 days.", density: "compact" }));
    expect(bad).toMatch(/<span class="font-semibold">Pay terms<\/span><span class="text-ink-muted"> · <\/span>Insiders were paid/);
    expect(html(h(FlagRow, { claim: "x", status: "contradicted", reason: "Why", density: "compact", tag: "Custom" }))).toContain(">Custom<");
    const unverified = html(h(FlagRow, { claim: "Pays $2,500 for one reel", status: "unverified", reason: "r", density: "compact" }));
    expect(unverified).not.toContain(">Rate<");
    expect(html(h(FlagRow, { claim: "Paid net-15", status: "contradicted", reason: "r" }))).not.toContain(">Pay terms<");
  });

  it("AnswerCard never shows a raw id; the footer names people in the body face", () => {
    const out = html(h(AnswerCard, { answerId: "ans_judgeB", rate: "$1,800", author: "Sam Okafor", via: "Judge A" }));
    expect(out).toContain('data-answer-id="ans_judgeB"');
    expect(out).not.toContain(">ans_judgeB");
    expect(out).not.toContain("font-mono");
    expect(out).toContain(">Sam Okafor via Judge A</span>");
    // No author: no footer meta at all (the board's feed row already says who answered).
    expect(html(h(AnswerCard, { answerId: "ans_3", rate: "$900" }))).not.toContain('title=""');
  });
});

describe("materials (glass redesign)", () => {
  it("Card tones map to materials, never to a border", () => {
    const tones = ["glass", "default", "raised", "sunken", "focus", "plain"] as const;
    const cls = { glass: "glass", default: "plate", raised: "plate-strong", sunken: "well", focus: "plate-focus" } as const;
    for (const tone of tones) {
      const out = html(h(Card, { tone }, "x"));
      expect(out, tone).not.toMatch(/border|border-line/);
      if (tone !== "plain") expect(out, tone).toContain(cls[tone]);
    }
    // Only the glass sheet takes the larger sheet radius.
    expect(html(h(Card, { tone: "glass" }, "x"))).toContain("rounded-xl");
  });

  it("Panel plain is a titled group with no box; its quiet label is sentence case", () => {
    const out = html(h(Panel, { tone: "plain", title: "Answers", titleSize: "xs", headingId: "a-h" }, "body"));
    expect(out).toContain('aria-labelledby="a-h"');
    expect(out).toContain('id="a-h"');
    expect(out).not.toContain("plate");
    expect(out).not.toContain("uppercase");
    expect(out).not.toContain("p-4");
  });

  it("buttons are capsules and the one-tap target stays 56 px", () => {
    for (const size of ["sm", "md", "lg", "tap"] as const) expect(html(h(Button, { size }, "Go")), size).toContain("rounded-full");
    expect(html(h(Button, { variant: "secondary" }, "Go"))).toContain("plate-strong");
    // The quiet primary: theme-tokened fill, no flat neon accent fill.
    expect(html(h(Button, {}, "Go"))).toContain("btn-primary");
    expect(html(h(Button, {}, "Go"))).not.toContain("bg-accent");
    expect(html(h(Button, { size: "tap" }, "Send"))).toContain("min-h-14");
  });

  it("a page root paints the ambient field; a nested theme paints a flat background", () => {
    expect(html(h(Theme, { theme: "board", root: true }))).toContain("field");
    expect(html(h(Theme, { theme: "light" }))).toContain("bg-bg");
  });

  it("no primitive shouts: labels are sentence case", () => {
    expect(html(h(LiveIndicator, { state: "live" }))).not.toContain("uppercase");
    expect(html(h(Stat, { label: "Paid", value: "$1,800" }))).not.toContain("uppercase");
    expect(html(h(AnswerCard, { rate: "$900", daysToPay: 60 }))).not.toContain("uppercase");
  });
});
