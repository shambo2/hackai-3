/** /join helpers. Pure where possible; unit-tested. */
import { JOIN_NAME_MAX, type JoinRequest, type JudgeSlot } from "@/lib/api/contracts";
import { isApiError } from "./api";

/** `?slot=a` / `?slot=B` -> "A" | "B"; anything else -> null (show the picker). */
export function parseSlot(raw: string | string[] | undefined | null): JudgeSlot | null {
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  return v === "A" || v === "B" ? v : null;
}

/** The name is optional on screen; the API needs one, so a blank name becomes "Judge A" / "Judge B". */
export function joinBody(slot: JudgeSlot, name: string): JoinRequest {
  const n = name.trim().slice(0, JOIN_NAME_MAX);
  return { slot, name: n || `Judge ${slot}` };
}

/** The `name` attribute of the /join first-name input. */
export const JOIN_NAME_FIELD = "name";

/**
 * The typed name, read from the form at submit (not React state), so text typed into the
 * server-rendered input before hydration is kept. Missing or not text -> "".
 */
export function nameFromForm(form: Pick<FormData, "get">): string {
  const v = form.get(JOIN_NAME_FIELD);
  return typeof v === "string" ? v : "";
}

/** Shown under the name field when someone else already has that name. */
export const NAME_TAKEN_COPY = "That name is taken. Try another, or leave it blank.";

/** The server rejects a name that belongs to someone else with a 400 on field `name`. */
export function joinNameError(e: unknown): string | null {
  return isApiError(e, "invalid_input") && e.field === JOIN_NAME_FIELD ? NAME_TAKEN_COPY : null;
}

export const SLOT_COPY: Record<JudgeSlot, { title: string; role: string; does: string }> = {
  A: { title: "Judge A", role: "You pass it on", does: "You'll get one question to pass on to a friend. One tap." },
  B: { title: "Judge B", role: "You answer", does: "You'll get one quick question about a brand. One tap, then Send." },
};

export interface SavedJoin {
  token: string;
  url: string;
  name: string;
}

const key = (slot: JudgeSlot) => `join:${slot}`;

export function loadJoin(slot: JudgeSlot): SavedJoin | null {
  try {
    const raw = localStorage.getItem(key(slot));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedJoin>;
    return typeof v.token === "string" && typeof v.url === "string" && /^\/[fa]\//.test(v.url) ? { token: v.token, url: v.url, name: String(v.name ?? "") } : null;
  } catch {
    return null;
  }
}

export function saveJoin(slot: JudgeSlot, v: SavedJoin | null): void {
  try {
    if (v) localStorage.setItem(key(slot), JSON.stringify(v));
    else localStorage.removeItem(key(slot));
  } catch {
    // Private mode: the waiting room still works for this visit.
  }
}
