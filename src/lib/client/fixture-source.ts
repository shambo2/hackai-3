/**
 * An EventSource stand-in that plays DEMO_EVENTS (development fixture mode only).
 * It reads the `after` cursor from the stream URL, like the real server.
 */
import { fixtureTimeline } from "./fixture";
import type { StreamSource } from "./sse";

export class FixtureSource implements StreamSource {
  onopen: StreamSource["onopen"] = null;
  onmessage: StreamSource["onmessage"] = null;
  onerror: StreamSource["onerror"] = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(url: string) {
    const after = Number(new URL(url, "http://local").searchParams.get("after") ?? "0") || 0;
    this.timers.push(setTimeout(() => this.onopen?.({}), 50));
    let t = 50;
    for (const { delay, event } of fixtureTimeline(after)) {
      t += delay;
      this.timers.push(setTimeout(() => this.onmessage?.({ data: JSON.stringify(event) }), t));
    }
  }

  close(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
