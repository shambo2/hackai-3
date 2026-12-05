/**
 * Judge-name aliasing: makes LLM cache keys independent of the names judges type at /join.
 *
 * Before hashing and before any model call, person-name fields in the input that equal a
 * judge's display name are replaced with a fixed token ("Judge A" / "Judge B"). After the
 * call (cache, fixture or model) every string in the output gets the real names back with a
 * deterministic single-pass replace. Citations are ids, so grounding (F9) is unaffected.
 *
 * Rules:
 *  - Only whole name-field values are masked (insiderName, creatorName, mutualName, name),
 *    so free text like "Dana, brand partnerships" never changes the key.
 *  - Restore is literal (no regex), so "$" or "(" in a name is safe, and single-pass, so a
 *    name that contains token text ("Judge Bea") is never replaced twice.
 *  - Tokens match only on word boundaries. A bare first word of a token ("Hi Judge,") maps
 *    to the first name of the person the text addresses (see `restoreNames` `addressed`).
 *  - A token right after a greeting word (Hi/Hey/Hello/Dear) gets the first name only:
 *    "Hi Judge A," -> "Hi Priya,". Elsewhere the full name: "forward this to Marcus Lee".
 *  - An empty name falls back to the token itself (no alias, nothing to restore).
 */
import type BetterSqlite3 from "better-sqlite3";
import { SEED_IDS } from "@/lib/db/seed-data";

export interface NameAlias {
  /** Fixed text used in keys and prompts, e.g. "Judge A". */
  token: string;
  /** The display name the person actually joined with. Equal to `token` when unchanged. */
  name: string;
}

export const JUDGE_TOKENS = { a: "Judge A", b: "Judge B" } as const;

/** Input fields that hold a person's display name (and only that). */
export const NAME_FIELDS: ReadonlySet<string> = new Set(["insiderName", "creatorName", "mutualName", "name"]);

/** Output fields holding ids; never rewritten. */
const ID_FIELDS: ReadonlySet<string> = new Set(["id", "citations", "candidateId"]);

/** Both judge aliases; an empty or missing name falls back to the token. */
export function judgeAliases(names: { a?: string | null; b?: string | null }): NameAlias[] {
  const pick = (n: string | null | undefined, token: string) => ({ token, name: n?.trim() ? n.trim() : token });
  return [pick(names.a, JUDGE_TOKENS.a), pick(names.b, JUDGE_TOKENS.b)];
}

const judgeStmts = new WeakMap<object, BetterSqlite3.Statement<[string, string], { id: string; name: string }>>();

/** Current judge display names from the app DB (creators table). [] when the table is missing. */
export function judgeAliasesFromDb(db: BetterSqlite3.Database): NameAlias[] {
  try {
    let stmt = judgeStmts.get(db);
    if (!stmt) {
      stmt = db.prepare<[string, string], { id: string; name: string }>("SELECT id, name FROM creators WHERE id IN (?, ?)");
      judgeStmts.set(db, stmt);
    }
    const rows = stmt.all(SEED_IDS.judgeA, SEED_IDS.judgeB);
    const byId = new Map(rows.map((r) => [r.id, r.name]));
    return judgeAliases({ a: byId.get(SEED_IDS.judgeA), b: byId.get(SEED_IDS.judgeB) });
  } catch {
    return [];
  }
}

/** True when at least one alias actually renames someone. */
export function hasActiveAlias(aliases: readonly NameAlias[]): boolean {
  return aliases.some((a) => a.name !== a.token);
}

/** Replace judge names in name fields with their tokens (deep copy; other values untouched). */
export function maskNames<T>(value: T, aliases: readonly NameAlias[]): T {
  const toToken = new Map<string, string>();
  for (const a of aliases) if (a.name !== a.token && !toToken.has(a.name)) toToken.set(a.name, a.token);
  if (toToken.size === 0) return value;
  const walk = (v: unknown, key: string | undefined): unknown => {
    if (typeof v === "string") return key !== undefined && NAME_FIELDS.has(key) ? (toToken.get(v.trim()) ?? v) : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, undefined));
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = walk(x, k);
      return out;
    }
    return v;
  };
  return walk(value, undefined) as T;
}

/** The tokens (from `aliases`) that appear as whole name-field values in a (masked) input. */
export function tokensInInput(value: unknown, aliases: readonly NameAlias[]): string[] {
  const tokens = new Set(aliases.map((a) => a.token));
  const found = new Set<string>();
  const walk = (v: unknown, key: string | undefined): void => {
    if (typeof v === "string") {
      if (key !== undefined && NAME_FIELDS.has(key) && tokens.has(v.trim())) found.add(v.trim());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, undefined));
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(value, undefined);
  return [...found];
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const isWordChar = (ch: string | undefined) => ch !== undefined && WORD_CHAR.test(ch);
const firstWord = (s: string) => s.trim().split(/\s+/)[0] ?? s;

interface Pattern {
  text: string;
  replacement: string;
  /** Used instead of `replacement` right after a greeting ("Hi Judge A," -> "Hi Priya,"). */
  afterGreeting?: string;
}

/** A greeting word, then spaces, at the end of the text before a token. */
const GREETING_BEFORE = /(?:^|[^\p{L}\p{N}_])(?:hi|hey|hello|dear)[ \t ]+$/iu;

/** Literal, single-pass, word-bounded replace. Longest pattern wins at each position. */
function replaceAll(text: string, patterns: readonly Pattern[]): string {
  let out = "";
  let i = 0;
  outer: while (i < text.length) {
    if (!isWordChar(text[i - 1])) {
      for (const p of patterns) {
        if (text.startsWith(p.text, i) && !isWordChar(text[i + p.text.length])) {
          out += p.afterGreeting !== undefined && GREETING_BEFORE.test(text.slice(Math.max(0, i - 12), i))
            ? p.afterGreeting
            : p.replacement;
          i += p.text.length;
          continue outer;
        }
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

export interface RestoreOptions {
  /** Token of the person the text speaks to or about by first name (e.g. the mutual in
   *  "Hi Judge,"). A bare first word of any token is restored to this person's first name. */
  addressed?: string;
}

/** Put real names back into every string of an output (ids left alone). */
export function restoreNames<T>(value: T, aliases: readonly NameAlias[], opts: RestoreOptions = {}): T {
  if (!hasActiveAlias(aliases)) return value;
  // Every token is a pattern (unchanged ones map to themselves) so a bare-first-word rule
  // can never eat the start of "Judge A" when only Judge B was renamed.
  // After a greeting a renamed judge gets their first name only ("Hi Priya,"), like "I'm Riley".
  const patterns: Pattern[] = aliases.map((a) =>
    a.name === a.token ? { text: a.token, replacement: a.name } : { text: a.token, replacement: a.name, afterGreeting: firstWord(a.name) },
  );
  const addressed = opts.addressed ? aliases.find((a) => a.token === opts.addressed) : undefined;
  if (addressed) {
    const bare = firstWord(addressed.token);
    if (bare && !aliases.some((a) => a.token === bare)) patterns.push({ text: bare, replacement: firstWord(addressed.name) });
  }
  patterns.sort((x, y) => y.text.length - x.text.length);
  const walk = (v: unknown, key: string | undefined): unknown => {
    if (key !== undefined && ID_FIELDS.has(key)) return v;
    if (typeof v === "string") return replaceAll(v, patterns);
    if (Array.isArray(v)) return v.map((x) => walk(x, undefined));
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = walk(x, k);
      return out;
    }
    return v;
  };
  return walk(value, undefined) as T;
}
