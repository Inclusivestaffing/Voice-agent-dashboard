import { Suspense } from "react";
import { previousPeriod } from "@/lib/metrics/aggregate";
import { parseBucket } from "@/lib/charts";
import { demoFilters } from "@/lib/demo/params";
import { liveOptions } from "@/lib/source";
import { loadOverview, overviewWorkspaces } from "@/lib/overview/load";
import { getWorkspaceFeedback } from "@/lib/humanlike/feedbackStore";
import { accuracySummary } from "@/lib/humanlike/feedback";
import { SAMPLE_ID } from "@/lib/live/conn";
import PortfolioDashboard from "@/components/overview/PortfolioDashboard";
import HumanlikeSection from "@/components/overview/HumanlikeSection";
import RetellAnalytics, { parseBreakdown } from "@/components/overview/RetellAnalytics";
import FilterBar from "@/components/filters/FilterBar";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const EXTRA_BREAKDOWNS = [{ id: "workspace", label: "Workspace" }];

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { usingSample, timezone } = await overviewWorkspaces();
  const { f } = demoFilters(sp, "/overview", { live: !usingSample, timezone });
  const prevRange = previousPeriod(f.from, f.to);
  const bucket = parseBucket(sp.bucket, f.from, f.to);
  const d = await loadOverview(f, prevRange, bucket);
  const range = { from: f.from, to: f.to };

  // Keep the date range when jumping into a workspace.
  const rangeQs = new URLSearchParams();
  for (const k of ["range", "from", "to", "ft", "tt"]) if (sp[k]) rangeQs.set(k, sp[k]);
  const openHref = (ws: string, call?: string) => {
    const q = new URLSearchParams(rangeQs);
    q.set("ws", ws);
    if (call) q.set("call", call);
    return `/overview/open?${q}`;
  };
  const callWs = new Map(d.workspaces.flatMap((w) => w.calls.map((c) => [c.call_id, w.id] as const)));

  const agentList = new Map<string, string>();
  for (const w of d.workspaces) for (const c of w.calls) if (c.agent_id) agentList.set(c.agent_id, `${c.agent_name ?? c.agent_id} · ${w.name}`);
  const opts = liveOptions([...d.calls], [...agentList.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
  const customKeys = opts.customFields.map((c) => c.key);
  const breakdown = parseBreakdown(sp.breakdown, customKeys, EXTRA_BREAKDOWNS);
  // Team feedback on the human-likeness findings is per workspace; show it when there's only one.
  const fb = d.workspaces.length === 1 ? await getWorkspaceFeedback(d.workspaces[0].id).catch(() => null) : null;
  const accuracy = fb ? accuracySummary(fb) : null;
  const failed = d.workspaces.filter((w) => w.error);

  return (
    <>
      <div className="flex items-end justify-between gap-4 flex-wrap mb-4">
        <div>
          <h1 className="text-2xl leading-tight font-semibold tracking-[-0.022em] text-zinc-900">Overview</h1>
          <p className="text-sm text-zinc-500 mt-1.5 max-w-2xl">
            {usingSample
              ? "Every workspace on one dashboard. You haven't created a workspace yet, so this shows the sample workspace. New workspaces appear here automatically."
              : `All ${d.workspaces.length} workspace${d.workspaces.length === 1 ? "" : "s"} on one dashboard, live from Retell. New workspaces appear here automatically.`}
          </p>
        </div>
      </div>

      <Suspense><FilterBar workspaceId="demo" compact options={opts} timezone={timezone} /></Suspense>

      {failed.length > 0 && (
        <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-800">
          Couldn&apos;t load calls for {failed.map((w) => w.name).join(", ")}. Their numbers are missing below; check the Retell key in that workspace&apos;s Settings.
        </div>
      )}

      {d.calls.length === 0 ? (
        <Empty title="No calls in this period">
          {usingSample ? "The sample data covers Aug 27 – Sep 30, 2026." : "None of your workspaces had calls that match these filters. Try a wider date range."}
        </Empty>
      ) : (
        <div className="space-y-14">
          <PortfolioDashboard d={d} bucket={bucket} range={range} openHref={openHref} />
          <HumanlikeSection s={d.hl} live={!usingSample} accuracy={accuracy}
            callHref={(id) => openHref(callWs.get(id) ?? SAMPLE_ID, id)} />
          <RetellAnalytics
            calls={d.calls}
            prevCalls={d.prevCalls}
            range={range}
            prevRange={prevRange}
            timezone={d.timezone}
            bucket={bucket}
            compare={sp.compare === "1"}
            breakdown={breakdown}
            customKeys={customKeys}
            extraBreakdowns={EXTRA_BREAKDOWNS}
            intro={`Retell's Call Dashboard for all workspaces combined (times in ${d.timezone}). Use Breakdown → Workspace to split any chart by client.`}
          />
        </div>
      )}
    </>
  );
}
