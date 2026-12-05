import { randomBytes } from "node:crypto";
import { nanoid } from "nanoid";

/** Runtime row ID: `<prefix>_<nanoid(12)>`. Seed rows use readable fixed IDs instead. */
export function newId(prefix: string): string {
  return `${prefix}_${nanoid(12)}`;
}

/** Unguessable URL-safe token: 144 random bits, base64url (24 chars). */
export function newToken(): string {
  return randomBytes(18).toString("base64url");
}
