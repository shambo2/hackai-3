/**
 * Copy that changes with the check kind. A brand check talks about "insiders" and pitching;
 * a manager check talks about "clients" and signing. Brand output stays exactly as before.
 * Pure; unit-tested in kind-copy.test.ts.
 */

/** "/?kind=manager" opens the start form on Manager (the /managers empty state links there). */
export function kindFromParam(value: string | string[] | undefined): "brand" | "manager" {
  return value === "manager" ? "manager" : "brand";
}

/** "manager" for a manager check; anything else (brand, agency, unknown) reads as a brand check. */
export type CopyKind = string | null | undefined;

export const isManagerKind = (kind: CopyKind): boolean => kind === "manager";

/** "insider" / "client" (singular). */
export function personWord(kind: CopyKind): string {
  return isManagerKind(kind) ? "client" : "insider";
}

/** "insiders" / "clients". */
export function peopleWord(kind: CopyKind): string {
  return `${personWord(kind)}s`;
}

/** The role under the last person on a path. */
export function lastHopRole(kind: CopyKind): string {
  return isManagerKind(kind) ? "Client" : "Insider";
}

/** The /brief page title. */
export function briefTitle(brandName: string, kind: CopyKind): string {
  return isManagerKind(kind) ? `What to know before you sign with ${brandName}` : `What to know before you pitch ${brandName}`;
}

/** The offer check intro on /brief. */
export function offerCheckIntro(kind: CopyKind): string {
  return `Claims from the offer you pasted, checked against what ${peopleWord(kind)} said.`;
}

/** The waiting line while the offer check runs on the board. */
export function offerCheckingLine(kind: CopyKind): string {
  return `Checking each claim against what ${peopleWord(kind)} said…`;
}

/** The empty answers feed on the board. */
export function noAnswersYet(kind: CopyKind): string {
  return `Answers show up here the moment ${isManagerKind(kind) ? "a client" : "an insider"} taps Send.`;
}

/** The ghost button that fills the offer box with the rehearsed manager offer. */
export const SAMPLE_OFFER_LABEL = "Use the sample offer";

/**
 * The mutual's phone page has no check kind in its payload (contract: brand { name } only).
 * Read it when the server sends it; otherwise a manager check shows in its words: the goal is
 * about signing, or the insider's best record is a contract ("X signed with Y.").
 */
export function isManagerMutual(page: { brand: { name: string; kind?: string }; goal: string; why: string }): boolean {
  if (page.brand.kind) return isManagerKind(page.brand.kind);
  return /\bsign(ing)?\b/i.test(page.goal) || /\bsigned with\b/i.test(page.why);
}

/** The line under "Can you pass this to X?" on the mutual's page. */
export function mutualAskLine(p: { requester: string; brand: string; goal: string; manager: boolean }): string {
  return p.manager
    ? `${p.requester} is deciding whether to sign with ${p.brand} and wants to hear from a client.`
    : `${p.requester} is weighing a ${p.goal} with ${p.brand} and wants to know what they pay.`;
}
