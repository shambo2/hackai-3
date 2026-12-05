"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BRAND } from "@/config/brand";
import { Button, Card, ErrorState, Panel, SectionHeader, Select, Skeleton, StatusPill, TextField, Theme, buttonClasses } from "@/components/ui";
import { REPLAY_SPEED_MAX, REPLAY_SPEED_MIN, type AdminStateResponse, type DemoTimer } from "@/lib/api/contracts";
import { USE_FIXTURE, admin, getCheck, isApiError, plainError } from "@/lib/client/api";
import { aiSourceSummary } from "@/lib/client/ai-steps";
import { countdown } from "@/lib/client/format";
import { useLoad, useNow } from "@/lib/client/hooks";

const SECRET_KEY = "admin-secret";
const SPEEDS = [0.5, 1, 2, 4, 8].filter((s) => s >= REPLAY_SPEED_MIN && s <= REPLAY_SPEED_MAX);

const TIMER_LABEL: Record<DemoTimer, string> = {
  stall: "Route stalls",
  late_answer: "Late answer (97 days)",
  judge_b_answer: "Judge B answer (fallback)",
  brief: "Brief builds",
};

function readSecret(): string | null {
  try {
    return sessionStorage.getItem(SECRET_KEY);
  } catch {
    return null;
  }
}
function writeSecret(v: string | null) {
  try {
    if (v) sessionStorage.setItem(SECRET_KEY, v);
    else sessionStorage.removeItem(SECRET_KEY);
  } catch {
    // Private mode: the secret lives in memory for this visit only.
  }
}

export function AdminPanel() {
  const [secret, setSecret] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // sessionStorage is client-only; read it once after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSecret(readSecret());
    setReady(true);
  }, []);
  const lock = useCallback(() => {
    writeSecret(null);
    setSecret(null);
  }, []);

  return (
    <Theme theme="board" root className="px-4 py-6 sm:px-8 lg:py-10">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <SectionHeader level={1} size="md" eyebrow={`${BRAND.name} · Demo controls`} title="Admin" />
        {!ready ? (
          <Skeleton height={160} />
        ) : secret ? (
          <Controls secret={secret} onLock={lock} />
        ) : (
          <Unlock
            onUnlock={(s) => {
              writeSecret(s);
              setSecret(s);
            }}
          />
        )}
      </main>
    </Theme>
  );
}

function Unlock({ onUnlock }: { onUnlock: (secret: string) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) {
      setError("Enter the admin secret.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Sets the httpOnly presenter cookie: `/` and the offer box then work without the secret.
      await admin.session(value.trim());
      onUnlock(value.trim());
    } catch (err) {
      setError(isApiError(err, "unauthorized") ? "That secret didn't work." : plainError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card as="section" padding="lg" className="flex max-w-xl flex-col gap-4">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <TextField
          id="admin-secret"
          label="Admin secret"
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={error ?? undefined}
          hint="Kept for this browser tab only. Never put it in a URL."
          disabled={busy}
        />
        <Button type="submit" variant="secondary" loading={busy} loadingLabel="Checking…">
          Unlock
        </Button>
      </form>
      <p className="text-caption text-ink-muted">
        Keep this page and the board on this laptop (localhost).
      </p>
    </Card>
  );
}

type Action = "reset" | "replay" | "golden_save" | "golden_replay" | "judge_b" | "late" | "stall" | "brief" | "demo";

function Controls({ secret, onLock }: { secret: string; onLock: () => void }) {
  const router = useRouter();
  const now = useNow(1000);
  const [state, setState] = useState<AdminStateResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [armed, setArmed] = useState<Action | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string; href?: string } | null>(null);
  const [speed, setSpeed] = useState(1);

  const refresh = useCallback(async () => {
    try {
      setState(await admin.state(secret));
      setLoadError(null);
    } catch (e) {
      if (isApiError(e, "unauthorized")) onLock();
      else setLoadError(plainError(e));
    }
  }, [secret, onLock]);

  // Refresh the presenter cookie whenever controls open (e.g. a secret restored from this tab).
  useEffect(() => {
    admin.session(secret).catch((e) => {
      if (isApiError(e, "unauthorized")) onLock();
    });
  }, [secret, onLock]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (alive) await refresh();
    };
    void run();
    const t = setInterval(run, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refresh]);

  // A two-step button disarms itself after a few seconds.
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  const checkId = state?.latestCheckId ?? null;

  async function run(action: Action, fn: () => Promise<{ text: string; href?: string }>, confirm = false) {
    if (confirm && armed !== action) {
      setArmed(action);
      return;
    }
    setArmed(null);
    setBusy(action);
    setResult(null);
    try {
      const r = await fn();
      setResult({ ok: true, ...r });
      await refresh();
    } catch (e) {
      setResult({ ok: false, text: isApiError(e, "conflict") ? "Already done for this check." : plainError(e) });
    } finally {
      setBusy(null);
    }
  }

  const needCheck = !checkId;

  return (
    <div className="flex flex-col gap-6">
      {USE_FIXTURE ? (
        <ErrorState layout="inline" icon="info" title="Fixture mode" description="NEXT_PUBLIC_USE_FIXTURE is on: buttons talk to the demo fixture, not the server." />
      ) : null}
      {loadError ? <ErrorState layout="inline" title="Couldn't read the demo state" description={loadError} /> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Now" headingId="now-h">
          {!state ? (
            <Skeleton height={140} />
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-body">
              <dt className="text-ink-muted">Latest check</dt>
              <dd className="min-w-0">
                {checkId ? (
                  <Link href={`/check/${encodeURIComponent(checkId)}`} className="truncate font-mono text-caption text-ink underline">
                    {checkId}
                  </Link>
                ) : (
                  <span className="text-ink-subtle">None yet</span>
                )}
              </dd>
              <dt className="text-ink-muted">AI output</dt>
              <dd className="text-ink">{checkId ? <AiSourceLine key={checkId} checkId={checkId} /> : <span className="text-ink-subtle">No check yet</span>}</dd>
              <dt className="text-ink-muted">Demo mode</dt>
              <dd className="font-semibold text-ink">{state.demoMode ? "On (cache, then demo templates; no model calls)" : "Off (live model)"}</dd>
              <dt className="text-ink-muted">Judges</dt>
              <dd className="flex flex-wrap gap-x-4 gap-y-1 text-ink">
                {(["A", "B"] as const).map((slot) => {
                  const j = state.judges.find((x) => x.slot === slot);
                  return (
                    <span key={slot}>
                      {slot}: {j?.joined ? j.name : <span className="text-ink-subtle">not joined</span>}
                    </span>
                  );
                })}
              </dd>
            </dl>
          )}
        </Panel>

        <Panel title="Timers" headingId="timers-h">
          {!state ? (
            <Skeleton height={140} />
          ) : state.timers.length === 0 ? (
            <p className="text-caption text-ink-muted">No check running.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {state.timers.map((t) => (
                <li key={t.timer} className="flex items-center justify-between gap-3">
                  <span className="text-body text-ink">{TIMER_LABEL[t.timer]}</span>
                  {t.done ? (
                    <StatusPill status="answered" label="Done" size="sm" />
                  ) : (
                    <span className="tabular text-caption text-ink-muted">
                      {t.dueAt
                        ? (countdown(t.dueAt, now) ?? (Date.parse(t.dueAt) > now ? "later" : "any moment"))
                        : "by hand"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Live fallbacks" headingId="fallback-h" aside={needCheck ? <span className="text-caption text-ink-subtle">Start a check first</span> : null}>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={needCheck}
            loading={busy === "judge_b"}
            onClick={() => run("judge_b", async () => (await admin.triggerAnswer(secret, checkId!, "judge_b"), { text: "Judge B's answer is in." }))}
          >
            Send Judge B&apos;s answer
          </Button>
          <Button
            variant="secondary"
            disabled={needCheck}
            loading={busy === "late"}
            onClick={() => run("late", async () => (await admin.triggerAnswer(secret, checkId!, "late"), { text: "The late-payment answer is in." }))}
          >
            Send the late answer now
          </Button>
          <Button
            variant={armed === "stall" ? "danger" : "secondary"}
            disabled={needCheck}
            loading={busy === "stall"}
            onClick={() =>
              run(
                "stall",
                async () => {
                  const r = await admin.stall(secret, checkId!);
                  return {
                    text: r.rerouteAt
                      ? "Route stalled; next path in about 2 s."
                      : r.nextRouteId
                        ? "Route stalled; the next path started."
                        : "Route stalled; no other path left.",
                  };
                },
                true,
              )
            }
          >
            {armed === "stall" ? "Tap again to stall" : "Stall a route now"}
          </Button>
          <Button
            variant="secondary"
            disabled={needCheck}
            loading={busy === "brief"}
            onClick={() =>
              run("brief", async () => {
                const r = await admin.buildBrief(secret, checkId!);
                return { text: `Brief built: ${r.itemCount} lines${r.droppedCount ? `, ${r.droppedCount} dropped for no source` : ""}.` };
              })
            }
          >
            Build brief now
          </Button>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Replay" headingId="replay-h">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              id="replay-speed"
              label="Speed"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
              wrapperClassName="w-32"
            />
            <Button
              variant="secondary"
              disabled={needCheck}
              loading={busy === "replay"}
              onClick={() =>
                run("replay", async () => {
                  const r = await admin.replay(secret, checkId!, speed);
                  router.push(`/check/${encodeURIComponent(r.checkId)}`);
                  return { text: `Replaying ${r.eventCount} events (${Math.round(r.durationMs / 1000)} s).`, href: `/check/${encodeURIComponent(r.checkId)}` };
                })
              }
            >
              Replay latest check
            </Button>
            <Button
              variant="secondary"
              loading={busy === "golden_replay"}
              onClick={() =>
                run("golden_replay", async () => {
                  const r = await admin.replayGolden(secret, speed);
                  router.push(`/check/${encodeURIComponent(r.checkId)}`);
                  return { text: `Replaying the golden run: ${r.eventCount} events (${Math.round(r.durationMs / 1000)} s).`, href: `/check/${encodeURIComponent(r.checkId)}` };
                })
              }
            >
              Replay golden
            </Button>
            <Button
              variant="ghost"
              disabled={needCheck}
              loading={busy === "golden_save"}
              onClick={() =>
                run("golden_save", async () => {
                  const r = await admin.saveGolden(secret, checkId!);
                  return { text: `Saved as golden: ${r.eventCount} events (${Math.round(r.durationMs / 1000)} s).` };
                })
              }
            >
              Save as golden
            </Button>
          </div>
        </Panel>

        <Panel title="Setup" headingId="setup-h">
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              disabled={!state}
              loading={busy === "demo"}
              onClick={() =>
                run("demo", async () => {
                  const r = await admin.demoMode(secret, !state!.demoMode);
                  return { text: r.on ? "Demo mode on." : "Demo mode off." };
                })
              }
            >
              {state?.demoMode ? "Turn demo mode off" : "Turn demo mode on"}
            </Button>
            <Button
              variant="danger"
              loading={busy === "reset"}
              onClick={() => run("reset", async () => (await admin.reset(secret), { text: "Reset done. Fresh seed loaded." }), true)}
            >
              {armed === "reset" ? "Tap again: erase all checks" : "Reset demo"}
            </Button>
            <Button variant="ghost" onClick={onLock}>
              Lock
            </Button>
          </div>
        </Panel>
      </div>

      <div role="status" aria-live="polite">
        {result ? (
          result.ok ? (
            <Card tone="raised" className="flex flex-wrap items-center gap-3">
              <StatusPill status="answered" label="Done" size="sm" />
              <span className="text-body text-ink">{result.text}</span>
              {result.href ? (
                <Link href={result.href} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                  Open board
                </Link>
              ) : null}
            </Card>
          ) : (
            <ErrorState layout="inline" title="That didn't work" description={result.text} />
          )
        ) : null}
      </div>
    </div>
  );
}

/** Where the latest check's AI output came from (live, cached, demo): honest here, kept off the board's headline row. */
function AiSourceLine({ checkId }: { checkId: string }) {
  const check = useLoad(() => getCheck(checkId));
  if (check.loading && !check.data) return <Skeleton shape="text" width="10rem" />;
  if (!check.data) return <span className="text-ink-subtle">Unknown</span>;
  return <span className="font-semibold">{aiSourceSummary(check.data.aiSteps ?? [])}</span>;
}
