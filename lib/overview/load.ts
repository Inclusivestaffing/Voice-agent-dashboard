import "server-only";
import { demoCalls, DEMO_BH, DEMO_TZ, DEMO_WORKSPACE, filterDemo, type DemoCall } from "../demo/openWater";
import { listWorkspaces, SAMPLE_ID, type LiveWorkspace } from "../live/conn";
import { liveAgents, liveCalls } from "../live/retell";
import { getHumanlikeMany } from "../humanlike/store";
import { sampleHumanlike } from "../humanlike/sample";
import { isResult, listened, type HumanlikeStored } from "../humanlike/schema";
import { summarizeHumanlike, type HumanlikeSummary } from "../humanlike/summary";
import { isCustomerCall, isGood, isPickedUp, summarize, type Bucket, type Summary } from "../metrics/aggregate";
import { distribution } from "../metrics/stats";
import type { Filters } from "../filters";

/**
 * The all-workspaces Overview. Every workspace in the saved list is loaded, so a workspace
 * created later shows up here without any extra setup. The sample workspace is used only
 * while no real workspace exists, so its numbers never mix with real clients.
 */

const WEEKDAYS: Record<string, [number, number]> = { mon: [9, 17], tue: [9, 17], wed: [9, 17], thu: [9, 17], fri: [9, 17] };

export interface AudioStats {
  /** Calls with a human-likeness result. */
  analyzed: number;
  /** Calls whose recording was measured (pitch / pace). */
  measured: number;
  pitchSpreadSt: number | null;   // median pitch movement within sentences, semitones
  rateWps: number | null;         // speaking rate, words per second
  rateCv: number | null;          // how much pace varies between sentences
  monotoneShare: number | null;   // share of sentences that sound flat
  mos: number | null;             // listening AI naturalness, 1–5
  listenedCalls: number;
  audioIssuesPerCall: number | null;
}

export interface WorkspaceStats {
  id: string;
  name: string;
  timezone: string;
  sample: boolean;
  error: string | null;
  agents: number;
  calls: DemoCall[];
  prevCalls: DemoCall[];
  s: Summary;
  p: Summary | null;
  hl: HumanlikeSummary;
  audio: AudioStats;
  negativeRate: number | null;
  health: Health;
}

export type HealthLevel = "good" | "watch" | "critical" | "idle";
export interface Health { level: HealthLevel; reasons: string[]; critical: string[] }

export interface Alert { workspace: string; workspaceId: string; level: "watch" | "critical"; text: string }

export interface AgentRow {
  key: string;
  workspace: string;
  workspaceId: string;
  agent: string;
  calls: number;
  successRate: number | null;
  pickedUpRate: number | null;
  avgDurationS: number | null;
  latencyMs: number | null;
  negativeRate: number | null;
  costCents: number;
  humanScore: number | null;
}

export interface OverviewData {
  workspaces: WorkspaceStats[];
  calls: DemoCall[];
  prevCalls: DemoCall[];
  s: Summary;
  p: Summary | null;
  hl: HumanlikeSummary;
  audio: AudioStats;
  humanlike: Map<string, HumanlikeStored>;
  agents: AgentRow[];
  alerts: Alert[];
  usingSample: boolean;
  timezone: string;
}

/** Workspaces the Overview covers: every created one, or the sample while there are none. */
export async function overviewWorkspaces(): Promise<{ list: (LiveWorkspace | null)[]; usingSample: boolean; timezone: string }> {
  const created = await listWorkspaces();
  if (!created.length) return { list: [null], usingSample: true, timezone: DEMO_TZ };
  // The most common time zone among clients is used for the shared charts.
  const tzCount = new Map<string, number>();
  for (const w of created) tzCount.set(w.timezone, (tzCount.get(w.timezone) ?? 0) + 1);
  const timezone = [...tzCount.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { list: created, usingSample: false, timezone };
}

const negRate = (calls: DemoCall[]) => {
  const rated = calls.filter((c) => c.user_sentiment && c.user_sentiment !== "Unknown");
  return rated.length ? rated.filter((c) => c.user_sentiment === "Negative").length / rated.length : null;
};

export function audioStats(calls: { call_id: string }[], results: Map<string, HumanlikeStored>): AudioStats {
  const rs = calls.map((c) => results.get(c.call_id)).filter(isResult);
  const measured = rs.filter((r) => r.acoustic?.analyzed);
  const med = (xs: (number | null | undefined)[]) => distribution(xs.map((x) => (x == null ? null : x))).median;
  const heard = rs.map((r) => r.listening).filter(listened);
  return {
    analyzed: rs.length,
    measured: measured.length,
    pitchSpreadSt: med(measured.map((r) => r.acoustic.pitch_spread_median_st)),
    rateWps: med(measured.map((r) => r.acoustic.rate_median_wps)),
    rateCv: med(measured.map((r) => r.acoustic.rate_cv)),
    monotoneShare: distribution(measured.map((r) => r.acoustic.monotone_share)).avg,
    mos: heard.length ? heard.reduce((a, l) => a + l.mos, 0) / heard.length : null,
    listenedCalls: heard.length,
    audioIssuesPerCall: heard.length ? heard.reduce((a, l) => a + l.issues.length, 0) / heard.length : null,
  };
}

/** Plain-English health check for one workspace. */
function healthOf(w: Omit<WorkspaceStats, "health">): Health {
  if (w.error) return { level: "critical", reasons: ["Couldn't load calls from Retell"], critical: ["Couldn't load calls from Retell"] };
  if (!w.s.total) return { level: "idle", reasons: ["No calls in this period"], critical: [] };
  const crit: string[] = [], watch: string[] = [];
  const lat = w.s.e2e_latency_ms.median;
  if (lat != null) { if (lat > 2000) crit.push(`Slow replies (${(lat / 1000).toFixed(1)}s median latency)`); else if (lat > 1400) watch.push(`Replies getting slow (${(lat / 1000).toFixed(1)}s median latency)`); }
  const sr = w.s.success_rate;
  if (sr != null && w.s.customer_calls >= 5) { if (sr < 0.4) crit.push(`Only ${Math.round(sr * 100)}% of customer calls ended well`); else if (sr < 0.6) watch.push(`${Math.round(sr * 100)}% of customer calls ended well`); }
  if (sr != null && w.p?.success_rate != null && w.p.customer_calls >= 5 && w.p.success_rate - sr >= 0.1) watch.push(`Success rate down ${Math.round((w.p.success_rate - sr) * 100)} points vs previous period`);
  if (w.negativeRate != null && w.s.total >= 5) { if (w.negativeRate > 0.3) crit.push(`${Math.round(w.negativeRate * 100)}% of callers left unhappy`); else if (w.negativeRate > 0.15) watch.push(`${Math.round(w.negativeRate * 100)}% negative sentiment`); }
  const err = (w.s.by_status.error ?? 0) / w.s.total;
  if (err > 0.1) crit.push(`${Math.round(err * 100)}% of calls errored`); else if (err > 0.03) watch.push(`${Math.round(err * 100)}% of calls errored`);
  if (w.hl.avg != null && w.hl.analyzed >= 3) { if (w.hl.avg < 50) crit.push(`Sounds robotic (human score ${w.hl.avg})`); else if (w.hl.avg < 65) watch.push(`Human score ${w.hl.avg}/100`); }
  if (w.audio.mos != null && w.audio.listenedCalls >= 3 && w.audio.mos < 3) watch.push(`Voice naturalness ${w.audio.mos.toFixed(1)}/5`);
  if (w.s.transfer_attempts >= 3 && (w.s.transfer_success_rate ?? 1) < 0.6) watch.push(`${Math.round((w.s.transfer_success_rate ?? 0) * 100)}% of transfers connected`);
  if (crit.length) return { level: "critical", reasons: [...crit, ...watch], critical: crit };
  if (watch.length) return { level: "watch", reasons: watch, critical: [] };
  return { level: "good", reasons: [], critical: [] };
}

async function loadOne(ws: LiveWorkspace | null, f: Filters, prev: { from: string; to: string }, bucket: Bucket) {
  const from = prev.from < f.from ? prev.from : f.from;
  const name = ws ? ws.name : DEMO_WORKSPACE.name;
  const id = ws ? ws.id : SAMPLE_ID;
  const timezone = ws ? ws.timezone : DEMO_TZ;
  let all: DemoCall[] = [];
  let error: string | null = null;
  let agents = 0;
  try {
    if (ws) {
      const [calls, list] = await Promise.all([liveCalls(ws, from, f.to), liveAgents(ws).catch(() => [])]);
      all = calls;
      agents = ws.agentIds.length || list.length;
    } else {
      all = demoCalls();
      agents = new Set(all.map((c) => c.agent_id)).size;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const tag = (c: DemoCall): DemoCall => ({ ...c, workspace_name: name });
  const calls = filterDemo(all, f).map(tag);
  const prevCalls = filterDemo(all, { ...f, ...prev }).map(tag);
  const ctx = { timezone, businessHours: ws ? WEEKDAYS : DEMO_BH };
  let results = new Map<string, HumanlikeStored>();
  try {
    if (ws) results = await getHumanlikeMany(ws.id, calls.map((c) => c.call_id));
    else { const s = sampleHumanlike(); results = new Map(calls.flatMap((c) => (s.has(c.call_id) ? [[c.call_id, s.get(c.call_id)!] as const] : []))); }
  } catch { /* human-likeness is optional */ }
  const base = {
    id, name, timezone, sample: !ws, error, agents, calls, prevCalls,
    s: summarize(calls, ctx),
    p: prevCalls.length ? summarize(prevCalls, ctx) : null,
    hl: summarizeHumanlike(calls, results, { timezone, bucket }),
    audio: audioStats(calls, results),
    negativeRate: negRate(calls),
  };
  return { stats: { ...base, health: healthOf(base) } as WorkspaceStats, results };
}

function agentRows(ws: WorkspaceStats[], results: Map<string, HumanlikeStored>): AgentRow[] {
  const rows: AgentRow[] = [];
  for (const w of ws) {
    const groups = new Map<string, DemoCall[]>();
    for (const c of w.calls) {
      const k = c.agent_name ?? c.agent_id ?? "Unknown agent";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(c);
    }
    for (const [agent, cs] of groups) {
      const customer = cs.filter(isCustomerCall);
      const scores = cs.map((c) => results.get(c.call_id)).filter(isResult).map((r) => r.score);
      rows.push({
        key: `${w.id}:${agent}`, workspace: w.name, workspaceId: w.id, agent, calls: cs.length,
        successRate: customer.length ? customer.filter(isGood).length / customer.length : null,
        pickedUpRate: cs.length ? cs.filter(isPickedUp).length / cs.length : null,
        avgDurationS: distribution(cs.map((c) => (c.duration_ms == null ? null : c.duration_ms / 1000))).avg,
        latencyMs: distribution(cs.map((c) => c.e2e_p50_ms)).median,
        negativeRate: negRate(cs),
        costCents: distribution(cs.map((c) => c.combined_cost_cents)).sum,
        humanScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      });
    }
  }
  return rows.sort((a, b) => b.calls - a.calls);
}

export async function loadOverview(f: Filters, prev: { from: string; to: string }, bucket: Bucket): Promise<OverviewData> {
  const { list, usingSample, timezone } = await overviewWorkspaces();
  const loaded = await Promise.all(list.map((ws) => loadOne(ws, f, prev, bucket)));
  const workspaces = loaded.map((l) => l.stats);
  const humanlike = new Map<string, HumanlikeStored>();
  for (const l of loaded) for (const [k, v] of l.results) humanlike.set(k, v);
  const calls = workspaces.flatMap((w) => w.calls);
  const prevCalls = workspaces.flatMap((w) => w.prevCalls);
  const ctx = { timezone };
  const alerts: Alert[] = workspaces.flatMap((w) =>
    w.health.level === "critical" || w.health.level === "watch"
      ? w.health.reasons.map((text) => ({ workspace: w.name, workspaceId: w.id, level: (w.health.critical.includes(text) ? "critical" : "watch") as Alert["level"], text }))
      : []);
  alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
  return {
    workspaces, calls, prevCalls,
    s: summarize(calls, ctx),
    p: prevCalls.length ? summarize(prevCalls, ctx) : null,
    hl: summarizeHumanlike(calls, humanlike, { timezone, bucket }),
    audio: audioStats(calls, humanlike),
    humanlike,
    agents: agentRows(workspaces, humanlike),
    alerts, usingSample, timezone,
  };
}
