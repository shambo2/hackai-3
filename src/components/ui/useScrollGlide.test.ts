import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLIDE_SETTLE_MS, startGlide, typingField } from "./useScrollGlide";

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

describe("typingField (no glide while someone types in the column)", () => {
  const inside = { contains: () => true };
  const outside = { contains: () => false };
  const el = (tagName: string, extra: Record<string, unknown> = {}) =>
    ({ tagName, offsetParent: {}, disabled: false, isContentEditable: false, ...extra }) as unknown as Element;

  it("holds the glide for an enabled, visible textarea or text input in the column", () => {
    expect(typingField(inside, el("TEXTAREA"))).not.toBeNull();
    expect(typingField(inside, el("INPUT", { type: "text" }))).not.toBeNull();
    expect(typingField(inside, el("DIV", { isContentEditable: true }))).not.toBeNull();
  });

  it("lets the glide run for buttons, radios, disabled or hidden fields, and focus outside the column", () => {
    expect(typingField(inside, null)).toBeNull();
    expect(typingField(inside, el("BUTTON"))).toBeNull();
    expect(typingField(inside, el("INPUT", { type: "radio" }))).toBeNull();
    // A submitted offer disables its textarea: the result must glide into view.
    expect(typingField(inside, el("TEXTAREA", { disabled: true }))).toBeNull();
    expect(typingField(inside, el("TEXTAREA", { offsetParent: null }))).toBeNull();
    expect(typingField(outside, el("TEXTAREA"))).toBeNull();
  });
});
