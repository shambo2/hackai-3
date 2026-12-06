import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLIDE_SETTLE_MS, cancelForHold, jumpDelta, startGlide } from "./useScrollGlide";

/** Just enough of an HTMLElement for startGlide: events, scrollTop, scrollTo. */
class FakeBox extends EventTarget {
  scrollTop = 240;
  onscrollend: null = null;
  listeners = 0;
  scrollTo(opts: { top: number; behavior: string }) {
    if (opts.behavior === "auto") this.scrollTop = opts.top;
  }
  override addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
    this.listeners++;
    super.addEventListener(...args);
  }
  override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
    this.listeners--;
    super.removeEventListener(...args);
  }
}

const asEl = (b: FakeBox) => b as unknown as HTMLElement;

describe("startGlide (spacer cleanup)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("finishes when the glide reaches the top", () => {
    const box = new FakeBox();
    const finish = vi.fn();
    startGlide(asEl(box), false, finish);
    box.scrollTop = 0;
    box.dispatchEvent(new Event("scrollend"));
    expect(finish).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(box.listeners).toBe(0);
  });

  it("finishes (drops the spacer) when the user scrolls away mid-glide", () => {
    const box = new FakeBox();
    const finish = vi.fn();
    startGlide(asEl(box), false, finish);
    box.dispatchEvent(new Event("wheel"));
    expect(finish).toHaveBeenCalledTimes(1);
    // The user stays scrolled down: a later scrollend or the timer must not fire it again.
    box.dispatchEvent(new Event("scrollend"));
    vi.advanceTimersByTime(5000);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(box.listeners).toBe(0);
  });

  it("ignores a scrollend away from the top, then finishes on the settle timer", () => {
    const box = new FakeBox();
    const finish = vi.fn();
    startGlide(asEl(box), false, finish);
    box.scrollTop = 80;
    box.dispatchEvent(new Event("scrollend"));
    expect(finish).not.toHaveBeenCalled();
    vi.advanceTimersByTime(GLIDE_SETTLE_MS.scrollend);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(box.listeners).toBe(0);
  });

  it("finishes at once under reduced motion", () => {
    const box = new FakeBox();
    const finish = vi.fn();
    startGlide(asEl(box), true, finish);
    expect(box.scrollTop).toBe(0);
    vi.advanceTimersByTime(0);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it("stop (unmount or a newer jump) clears the timer and listeners without finishing", () => {
    const box = new FakeBox();
    const finish = vi.fn();
    const stop = startGlide(asEl(box), false, finish);
    stop();
    box.scrollTop = 0;
    box.dispatchEvent(new Event("scrollend"));
    box.dispatchEvent(new Event("touchstart"));
    vi.advanceTimersByTime(5000);
    expect(finish).not.toHaveBeenCalled();
    expect(box.listeners).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("jumpDelta (which moves count as a jump)", () => {
  // The board's column has 24px top padding: the first anchor sits at 24 and visibleTop = scrollTop + 24.
  const PAD = 24;

  it("a new item at the top pushes the first anchor down: that is the jump", () => {
    expect(jumpDelta([{ before: PAD, now: PAD + 120 }, { before: 300, now: 420 }], 0 + PAD)).toBe(120);
  });

  it("growth below the visible top is not a jump (the offer form opening moves only the section under it)", () => {
    // Brief card at the top stays; Answers below it moves down 230px.
    expect(jumpDelta([{ before: PAD, now: PAD }, { before: 900, now: 1130 }], 0 + PAD)).toBe(0);
    // Same while the viewer is scrolled down 192px: Answers starts below the visible top.
    expect(jumpDelta([{ before: PAD, now: PAD }, { before: 900, now: 1130 }], 192 + PAD)).toBe(0);
  });

  it("without the padding, the first anchor at 24 would not count at scrollTop 0", () => {
    expect(jumpDelta([{ before: PAD, now: PAD + 120 }], 0)).toBe(0);
  });

  it("scrolled down: an anchor above the visible top that moved still counts", () => {
    expect(jumpDelta([{ before: PAD, now: PAD + 150 }, { before: 400, now: 550 }], 300 + PAD)).toBe(150);
    // An anchor exactly at the visible top counts too.
    expect(jumpDelta([{ before: 324, now: 384 }], 300 + PAD)).toBe(60);
  });

  it("skips new anchors and moves under 2px", () => {
    expect(jumpDelta([{ before: undefined, now: PAD }, { before: PAD, now: PAD + 1 }], PAD)).toBe(0);
    expect(jumpDelta([], 0)).toBe(0);
  });
});

describe("cancelForHold (data-glide-hold in the column)", () => {
  it("cancels the queued frame, stops a running glide and drops the spacer", () => {
    const cancelFrame = vi.fn();
    const stop = vi.fn();
    const remove = vi.fn();
    const refs = { frame: { current: 7 }, stopGlide: { current: stop as (() => void) | null }, spacer: { current: { remove } as { remove(): void } | null } };
    cancelForHold(refs, cancelFrame);
    expect(cancelFrame).toHaveBeenCalledWith(7);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(refs.stopGlide.current).toBeNull();
    expect(refs.spacer.current).toBeNull();
  });

  it("is safe with nothing queued, running or added", () => {
    const refs = { frame: { current: 0 }, stopGlide: { current: null }, spacer: { current: null } };
    expect(() => cancelForHold(refs, () => {})).not.toThrow();
  });
});
