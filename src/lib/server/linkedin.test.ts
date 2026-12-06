import { describe, expect, it } from "vitest";
import { clipText, matchLinkedIn, normalizeCompany, parseConnectedOn, parseLinkedInCsv, shortName } from "./linkedin";
import { linkedInHeadline, linkedInSummary, peopleLine, titleWordsLine, connectedLine } from "@/lib/client/linkedin";

const HEADER = "First Name,Last Name,URL,Email Address,Company,Position,Connected On";

describe("normalizeCompany", () => {
  it.each([
    ["Lumen Skincare", "lumen skincare"],
    ["LUMEN SKINCARE, INC.", "lumen skincare"],
    ["Lumen Skincare Ltd", "lumen skincare"],
    ["Lumen Skincare Co.", "lumen skincare"],
    ["Lumen-Skincare Inc. Ltd.", "lumen skincare"],
    ["Kettle & Crumb", "kettle crumb"],
    ["Kettle and Crumb Co", "kettle crumb"],
    ["Café Lumière", "cafe lumiere"],
    ["Co", "co"],
    ["  ", ""],
  ])("%s -> %s", (raw, want) => expect(normalizeCompany(raw)).toBe(want));
});

describe("parseConnectedOn / shortName", () => {
  it("reads LinkedIn and ISO dates", () => {
    expect(parseConnectedOn("05 Oct 2026")).toBe("2026-10-05");
    expect(parseConnectedOn("5 Sept 2024")).toBe("2024-09-05");
    expect(parseConnectedOn("2025-01-31")).toBe("2025-01-31");
    expect(parseConnectedOn("yesterday")).toBeNull();
    expect(parseConnectedOn("40 Jan 2024")).toBeNull();
  });
  it("keeps first name and last initial only", () => {
    expect(shortName("Dana", "Kowalczyk")).toBe("Dana K.");
    expect(shortName(" Mary  Ann ", "o'brien")).toBe("Mary Ann O.");
    expect(shortName("Dana", "")).toBe("Dana");
    expect(shortName("", "")).toBe("");
    expect(shortName("", "Kowalczyk")).toBe("");
    expect(shortName("Dana", "(Kowalczyk)")).toBe("Dana");
    expect(shortName("Dana", "123")).toBe("Dana");
    expect(shortName("Zoë", "Ørsted")).toBe("Zoë Ø.");
  });
  it("cuts long text on a word boundary with an ellipsis", () => {
    expect(clipText("Brand Manager", 80)).toBe("Brand Manager");
    const t = clipText("Senior Manager, Creator Partnerships and Brand Programs for North America and Europe", 40);
    expect(t).toBe("Senior Manager, Creator Partnerships…");
    expect(Array.from(t).length).toBeLessThanOrEqual(40);
    const word = clipText("x".repeat(100), 80);
    expect(Array.from(word)).toHaveLength(80);
    expect(word.endsWith("…")).toBe(true);
  });
});

describe("parseLinkedInCsv", () => {
  it("returns null without a header in the first records", () => {
    expect(parseLinkedInCsv("a,b\n1,2\n")).toBeNull();
    expect(parseLinkedInCsv("Notes:\n".repeat(30) + HEADER + "\nA,B,,,C,D,01 Jan 2020\n")).toBeNull();
  });
  it("finds the header with reordered columns and skips blank lines", () => {
    const p = parseLinkedInCsv("Company,First Name,Last Name\n\nLumen Skincare,Dana,Kowalczyk\n,,\n");
    expect(p?.rows).toEqual([{ name: "Dana K.", company: "Lumen Skincare", position: "", connectedOn: null }]);
  });
  it("caps rows and flags truncation", () => {
    const csv = HEADER + "\n" + Array.from({ length: 5 }, (_, i) => `P${i},L,,,C${i},T,01 Jan 2020`).join("\n");
    const p = parseLinkedInCsv(csv, 3);
    expect(p?.rows).toHaveLength(3);
    expect(p?.truncated).toBe(true);
  });
  it("never carries URL or email into a row", () => {
    const p = parseLinkedInCsv(`${HEADER}\nDana,Kowalczyk,https://linkedin.example/in/x,dana@mail.example,Lumen Skincare,Brand Manager,01 Jan 2026\n`);
    expect(JSON.stringify(p)).not.toMatch(/linkedin\.example|mail\.example|Kowalczyk/);
  });
});

describe("matchLinkedIn", () => {
  const brands = [
    { id: "br_lumen", name: "Lumen Skincare" },
    { id: "br_kettle", name: "Kettle & Crumb" },
  ];
  it("groups people per brand, keeps the latest date and distinct positions", () => {
    const csv = [
      HEADER,
      "Dana,K,,,Lumen Skincare Inc,Brand Manager,01 Jan 2025",
      "Eli,M,,,lumen skincare,Brand Manager,03 Mar 2026",
      "Fay,N,,,Lumen Skincare,Founder,02 Feb 2024",
      "Gus,P,,,Kettle and Crumb,,",
      "Hal,Q,,,Other Co,CEO,01 Jan 2020",
    ].join("\n");
    const r = matchLinkedIn(parseLinkedInCsv(csv)!, brands);
    expect(r).toMatchObject({ connections: 5, companies: 3, peopleAtBrands: 4 });
    expect(r.matches[0]).toMatchObject({ brandId: "br_lumen", count: 3, positions: ["Brand Manager", "Founder"], latestConnectedOn: "2026-03-03" });
    expect(r.matches[1]).toMatchObject({ brandId: "br_kettle", count: 1, positions: [], latestConnectedOn: null, people: [{ name: "Gus P.", position: "" }] });
    expect(r.topTitleWords).toEqual([
      { word: "Brand", count: 2 },
      { word: "Manager", count: 2 },
      { word: "CEO", count: 1 },
    ]);
  });
});

describe("title words keep all-caps words", () => {
  it("EMEA stays EMEA, a shouted MANAGER in one row does not win", () => {
    const csv = [HEADER, "A,B,,,X,Head of EMEA Sales,", "C,D,,,Y,EMEA Manager,", "E,F,,,Z,Sales Manager,", "G,H,,,W,MANAGER,"].join("\n");
    const r = matchLinkedIn(parseLinkedInCsv(csv)!, []);
    expect(r.topTitleWords).toEqual([
      { word: "Manager", count: 3 },
      { word: "EMEA", count: 2 },
      { word: "Sales", count: 2 },
    ]);
  });
});

describe("long title words are cut", () => {
  it("caps a title word at 24 characters with an ellipsis", () => {
    const r = matchLinkedIn(parseLinkedInCsv(`${HEADER}
A,B,,,X,${"Partnerships".repeat(5)},`)!, []);
    expect(Array.from(r.topTitleWords[0].word)).toHaveLength(24);
    expect(r.topTitleWords[0].word.endsWith("…")).toBe(true);
  });
});

describe("client wording", () => {
  it("formats the summary lines", () => {
    expect(linkedInSummary({ connections: 412, companies: 230 })).toBe("From LinkedIn: 412 connections at 230 companies.");
    expect(linkedInSummary({ connections: 1, companies: 1 })).toBe("From LinkedIn: 1 connection at 1 company.");
    expect(linkedInSummary({ connections: 24, companies: 17 }, "sample")).toBe("From the sample file: 24 connections at 17 companies.");
    expect(linkedInHeadline({ peopleAtBrands: 2 })).toBe("You know 2 people at brands in the network");
    expect(linkedInHeadline({ peopleAtBrands: 1 })).toBe("You know 1 person at brands in the network");
    expect(linkedInHeadline({ peopleAtBrands: 0 })).toBe("No one you know works at a brand in the network yet");
    expect(titleWordsLine({ topTitleWords: [{ word: "Manager", count: 40 }, { word: "Founder", count: 22 }] })).toBe("Most common title words: Manager (40), Founder (22)");
    expect(titleWordsLine({ topTitleWords: [] })).toBeNull();
    expect(peopleLine({ count: 3, people: [{ name: "Dana K.", position: "Brand Manager" }, { name: "Eli M.", position: "" }] })).toBe("Dana K., Brand Manager · Eli M. and 1 more");
    expect(connectedLine("2026-09-12")).toBe("Latest connection Sep 2026");
    expect(connectedLine(null)).toBeNull();
  });
});
