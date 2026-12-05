import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROUTE_TIMEOUT_MS,
  IllegalTransitionError,
  checkDeadline,
  deadlineFor,
  isOpen,
  isPastDeadline,
  msUntilDeadline,
  nextRoute,
  transition,
  type RouteState,
} from "./reroute";

const T0 = new Date("2026-12-05T15:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

function route(p: Partial<RouteState> = {}): RouteState {
  return { id: "r1", status: "pending", deadlineAt: deadlineFor(T0), ...p };
}

describe("deadline helpers", () => {
  it("deadline = start + 45 s by default", () => {
    expect(DEFAULT_ROUTE_TIMEOUT_MS).toBe(45_000);
    expect(deadlineFor(T0)).toBe("2026-12-05T15:00:45.000Z");
    expect(deadlineFor(T0, 1000)).toBe("2026-12-05T15:00:01.000Z");
  });

  it("msUntilDeadline / isPastDeadline (≥ deadline counts as past)", () => {
    const r = route();
    expect(msUntilDeadline(r, at(40_000))).toBe(5_000);
    expect(isPastDeadline(r, at(44_999))).toBe(false);
    expect(isPastDeadline(r, at(45_000))).toBe(true);
    expect(msUntilDeadline({ deadlineAt: null }, T0)).toBe(Number.POSITIVE_INFINITY);
    expect(isPastDeadline({ deadlineAt: "garbage" }, T0)).toBe(false);
  });

  it("isOpen only for pending/forwarded", () => {
    expect(["pending", "forwarded", "answered", "stalled", "rerouted"].map((s) => isOpen(s as never))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("transition", () => {
  it("happy path pending → forwarded → answered, without mutating input", () => {
    const r0 = route();
    const r1 = transition(r0, { type: "forward" }, at(1000));
    const r2 = transition(r1, { type: "answer", again: "yes" }, at(2000));
    expect(r0.status).toBe("pending");
    expect(r1.status).toBe("forwarded");
    expect(r2.status).toBe("answered");
    expect(r2.updatedAt).toBe("2026-12-05T15:00:02.000Z");
  });

  it("direct insider can answer from pending; again='no' still counts as answered", () => {
    expect(transition(route(), { type: "answer", again: "no" }, T0).status).toBe("answered");
  });

  it("timeout → stalled → rerouted", () => {
    const stalled = transition(route({ status: "forwarded" }), { type: "timeout" }, at(45_000));
    expect(stalled).toMatchObject({ status: "stalled", stalledReason: "timeout" });
    expect(transition(stalled, { type: "reroute" }, at(45_001)).status).toBe("rerouted");
  });

  it("again='unsure' triggers a stall from pending or forwarded", () => {
    for (const status of ["pending", "forwarded"] as const) {
      const r = transition(route({ status }), { type: "answer", again: "unsure" }, T0);
      expect(r).toMatchObject({ status: "stalled", stalledReason: "unsure" });
    }
  });

  it("timeout before the deadline throws", () => {
    expect(() => transition(route(), { type: "timeout" }, at(10_000))).toThrow(IllegalTransitionError);
  });

  it("illegal transitions throw typed errors", () => {
    const cases: [RouteState["status"], Parameters<typeof transition>[1]][] = [
      ["answered", { type: "forward" }],
      ["forwarded", { type: "forward" }],
      ["answered", { type: "timeout" }],
      ["stalled", { type: "answer", again: "yes" }],
      ["pending", { type: "reroute" }],
      ["rerouted", { type: "reroute" }],
    ];
    for (const [status, event] of cases) {
      try {
        transition(route({ status }), event, at(60_000));
        expect.unreachable(`${status} --${event.type}--> should throw`);
      } catch (e) {
        expect(e).toBeInstanceOf(IllegalTransitionError);
        expect((e as IllegalTransitionError).from).toBe(status);
        expect((e as IllegalTransitionError).event).toBe(event.type);
        expect((e as Error).name).toBe("IllegalTransitionError");
      }
    }
  });
});

describe("checkDeadline", () => {
  it("stalls open routes past deadline, leaves others untouched", () => {
    const r = route();
    expect(checkDeadline(r, at(1000))).toBe(r);
    expect(checkDeadline(r, at(45_000)).status).toBe("stalled");
    const done = route({ status: "answered" });
    expect(checkDeadline(done, at(99_000))).toBe(done);
  });
});

describe("nextRoute", () => {
  const c = (insiderId: string, firstHop: string) => ({ insiderId, firstHop });
  // rank order: I1 (via M1) is active; queue holds I2 (M1), I5 (M3), I6 (M2)
  const queue = [c("I2", "M1"), c("I5", "M3"), c("I6", "M2")];

  it("timeout → stalled → next route skips first hops already active", () => {
    // I3 (via M2) timed out; active routes: I1 via M1, I4 via I4
    let r3 = route({ id: "I3", status: "forwarded" });
    r3 = transition(r3, { type: "timeout" }, at(45_000));
    r3 = transition(r3, { type: "reroute" }, at(45_000));
    expect(r3.status).toBe("rerouted");
    const next = nextRoute(queue, ["I1", "I3", "I4"], ["M1", "I4"]);
    // I2 shares M1 (active) → skip; I5 via M3 is free
    expect(next).toEqual({ route: c("I5", "M3"), exhausted: false, relaxed: false });
  });

  it("relaxes the distinct-first-hop rule when every untried candidate collides", () => {
    expect(nextRoute([c("I2", "M1")], ["I1"], ["M1"])).toEqual({ route: c("I2", "M1"), exhausted: false, relaxed: true });
  });

  it("all routes stalled/used → null and exhausted", () => {
    expect(nextRoute(queue, ["I2", "I5", "I6"], [])).toEqual({ route: null, exhausted: true, relaxed: false });
    expect(nextRoute([], [])).toEqual({ route: null, exhausted: true, relaxed: false });
  });
});
