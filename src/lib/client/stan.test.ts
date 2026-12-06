import { describe, expect, it } from "vitest";
import { stanHeadline, stanMatchLine, stanSummary } from "./stan";

describe("Stan card wording", () => {
  it("labels the source: sample file or Stan", () => {
    expect(stanSummary({ customers: 24, sharedCustomers: 7 }, "sample")).toBe("From the sample file: 24 customers, 7 shared with creators in the network.");
    expect(stanSummary({ customers: 1, sharedCustomers: 0 })).toBe("From Stan: 1 customer, 0 shared with creators in the network.");
  });

  it("headline names the top match, or says nobody", () => {
    expect(stanHeadline({ matches: [{ creatorId: "cr_25", name: "Lucia R.", sharedCount: 4 }] })).toBe("You share 4 buyers with Lucia R.");
    expect(stanHeadline({ matches: [] })).toBe("None of your customers buy from creators in the network yet");
    expect(stanMatchLine(3)).toBe("3 shared buyers");
  });
});
