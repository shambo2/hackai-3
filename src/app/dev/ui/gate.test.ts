import { describe, expect, it } from "vitest";
import { devUiEnabled } from "./gate";

describe("devUiEnabled", () => {
  it("is on in development and test", () => {
    expect(devUiEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(devUiEnabled({ NODE_ENV: "test" })).toBe(true);
  });
  it("is off in production unless ENABLE_DEV_UI=true", () => {
    expect(devUiEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(devUiEnabled({ NODE_ENV: "production", ENABLE_DEV_UI: "" })).toBe(false);
    expect(devUiEnabled({ NODE_ENV: "production", ENABLE_DEV_UI: "1" })).toBe(false);
    expect(devUiEnabled({ NODE_ENV: "production", ENABLE_DEV_UI: "true" })).toBe(true);
  });
});
