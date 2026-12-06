import { describe, expect, it } from "vitest";
import { ApiRequestError } from "./api";
import { stanError, stanHeadline, stanMatchLine, stanSummary } from "./stan";

const noor = { creatorId: "cr_01", name: "Noor H.", sharedCount: 4 };

describe("Stan card wording", () => {
  it("labels the source: sample file or Stan; says buyers", () => {
    expect(stanSummary({ customers: 24, sharedCustomers: 7, matches: [noor] }, "sample")).toBe("From the sample file: 24 buyers, 7 shared with creators in the network.");
    expect(stanSummary({ customers: 24, sharedCustomers: 7, matches: [noor] })).toBe("From Stan: 24 buyers, 7 shared with creators in the network.");
  });

  it("with no listed creator the summary is counts only, so the empty state is said once", () => {
    expect(stanSummary({ customers: 1, sharedCustomers: 0, matches: [] })).toBe("From Stan: 1 buyer.");
  });

  it("headline names the top match, asks for 20+ buyers, or says nobody shares 3", () => {
    expect(stanHeadline({ matches: [noor], customers: 24 })).toBe("You share 4 buyers with Noor H.");
    expect(stanHeadline({ matches: [], customers: 19 })).toBe("Add at least 20 buyers to see who you share them with");
    expect(stanHeadline({ matches: [], customers: 20 })).toBe("No creator in the network shares 3 or more of your buyers");
    expect(stanMatchLine(3)).toBe("3 buyers");
    expect(stanMatchLine(1)).toBe("1 buyer");
  });

  it("error titles per error", () => {
    expect(stanError(new ApiRequestError("rate_limited", "x", 429)).title).toBe("Too many uploads");
    expect(stanError(new ApiRequestError("unavailable", "x", 503)).title).toBe("Matching isn't set up");
    expect(stanError(new ApiRequestError("invalid_input", "No email column found.", 400, "csvText"))).toEqual({ title: "Couldn't read the file", message: "No email column found." });
    expect(stanError(new ApiRequestError("payload_too_large", "x", 413)).title).toBe("Couldn't read the file");
  });
});
