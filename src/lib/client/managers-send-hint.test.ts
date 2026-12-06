import { describe, expect, it } from "vitest";
import type { ManagerPathHop } from "@/lib/api/contracts";
import { sendHint } from "./managers";

const hop = (name: string, role: ManagerPathHop["role"], tie: ManagerPathHop["tie"]): ManagerPathHop => ({
  id: `id_${name}`,
  name,
  role,
  tie,
  tieWeight: tie ? 0.8 : null,
});

describe("sendHint", () => {
  it("uses the tie from you to the first person on the path", () => {
    const hops = [hop("Riley Moss", "you", "met"), hop("Tamsin Reid", "mutual", "contact"), hop("Leah Ferreira", "client", null)];
    expect(sendHint(hops)).toBe("You met Tamsin in person. Send it by text or DM.");
  });

  it("names the client when the path is direct", () => {
    expect(sendHint([hop("Riley Moss", "you", "email"), hop("Leah Ferreira", "client", null)])).toBe(
      "You and Leah have emailed. Reply in that thread.",
    );
  });

  it("covers every tie type", () => {
    for (const tie of ["met", "email", "community", "contact", "shared_buyers"] as const) {
      expect(sendHint([hop("You", "you", tie), hop("Tamsin Reid", "client", null)])).toMatch(/Tamsin/);
    }
  });

  it("returns null without a tie or a second hop", () => {
    expect(sendHint([hop("Riley Moss", "you", null), hop("Leah Ferreira", "client", null)])).toBeNull();
    expect(sendHint([hop("Riley Moss", "you", "met")])).toBeNull();
  });
});
