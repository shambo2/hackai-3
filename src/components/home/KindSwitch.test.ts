import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreateCheckRequestSchema } from "@/lib/api/contracts";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { KindSwitch } from "./KindSwitch";
import { START_COPY, validateStart } from "./StartForm";

describe("Brand · Manager switch", () => {
  it("is a labelled radio group with Brand checked by default", () => {
    const html = renderToStaticMarkup(h(KindSwitch, { value: "brand", onChange: () => {} }));
    expect(html).toContain("<fieldset");
    expect(html).toContain("What are you checking?");
    expect(html).toMatch(/checked="" value="brand"/);
    expect(html).not.toMatch(/checked="" value="manager"/);
    // Quiet: never the ember accent (ember means live).
    expect(html).not.toMatch(/accent/);
  });

  it("checks Manager when picked", () => {
    const html = renderToStaticMarkup(h(KindSwitch, { value: "manager", onChange: () => {} }));
    expect(html).toMatch(/checked="" value="manager"/);
  });

  it("brand copy is unchanged; manager copy asks for the manager", () => {
    expect(START_COPY.brand).toMatchObject({ label: "Which brand do you want to reach?", placeholder: "e.g. Lumen Skincare", submit: "Find insiders" });
    expect(START_COPY.manager.label).toBe("Which manager reached out to you?");
    expect(START_COPY.manager.placeholder).toBe("e.g. Starpath Talent Group");
    // Exactly the warmed goal, so manager checks hit the cached AI rows.
    expect(START_COPY.manager.goal).toBe(DEMO_MANAGER_ENTITIES.goal);
    expect(START_COPY.brand.goal).toBe("paid reel deal");
    for (const c of Object.values(START_COPY)) for (const s of Object.values(c)) expect(s).not.toMatch(/—/);
  });

  it("validates per kind; a manager body passes the contract", () => {
    expect(validateStart("", "x", "manager")).toEqual({ brand: "Type the manager's name." });
    expect(validateStart("", "x")).toEqual({ brand: "Type a brand or agency name." });
    expect(CreateCheckRequestSchema.safeParse({ brand: "Starpath Talent Group", goal: START_COPY.manager.goal, kind: "manager" }).success).toBe(true);
  });
});
