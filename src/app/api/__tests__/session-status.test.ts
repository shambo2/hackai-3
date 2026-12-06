import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as status, POST as session } from "../admin/session/route";
import { adminHeaders, body, getReq, postReq, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

describe("GET /api/admin/session", () => {
  it("answers 200 with unlocked=false when there is no session, and reveals nothing else", async () => {
    const res = await status(getReq("/api/admin/session"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await body(res)).toEqual({ unlocked: false });
  });

  it("is false for a forged cookie", async () => {
    const res = await status(getReq("/api/admin/session", { cookie: "presenter_session=v2.9999999999999.abc.def" }));
    expect(await body(res)).toEqual({ unlocked: false });
  });

  it("is true with a real session cookie or the admin header", async () => {
    const set = (await session(postReq("/api/admin/session", {}, adminHeaders))).headers.get("set-cookie")!;
    const cookie = set.split(";")[0];
    expect(await body(await status(getReq("/api/admin/session", { cookie })))).toEqual({ unlocked: true });
    expect(await body(await status(getReq("/api/admin/session", adminHeaders)))).toEqual({ unlocked: true });
  });
});
