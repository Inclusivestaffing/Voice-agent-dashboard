import Link from "next/link";
import { METRICS, pctDelta, timeSeries, type Bucket } from "@/lib/metrics/aggregate";
import { SENTIMENT_COLOR } from "@/lib/colors";
import type { OverviewData, WorkspaceStats, HealthLevel, AgentRow } from "@/lib/overview/load";
import Chart from "@/components/charts/Chart";
import { Card, Delta, Kpi, cx, fmtDur, fmtMoney, fmtMs, fmtPct } from "@/components/ui";

const SLOTS = ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6", "--s7", "--s8"];

const HEALTH: Record<HealthLevel, { label: string; dot: string; pill: string }> = {
  good: { label: "Healthy", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 border-emerald-200/80" },
  watch: { label: "Watch", dot: "bg-amber-500", pill: "bg-amber-50 text-amber-800 border-amber-200/80" },
  critical: { label: "Needs attention", dot: "bg-rose-500", pill: "bg-rose-50 text-rose-700 border-rose-200/80" },
  idle: { label: "No calls", dot: "bg-zinc-300", pill: "bg-zinc-50 text-zinc-500 border-zinc-200" },
};

export function HealthPill({ level }: { level: HealthLevel }) {
  const h = HEALTH[level];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap", h.pill)}>
      <span className={cx("h-1.5 w-1.5 rounded-full", h.dot)} aria-hidden />{h.label}
    </span>
  );
}

/**
 * The all-workspaces Overview: portfolio totals, a health check per workspace, side-by-side
 * comparisons, voice & audio quality and an agent leaderboard. Every workspace in the saved
 * list is included automatically.
 */
export default function PortfolioDashboard({ d, bucket, range, openHref }: {
  d: OverviewData; bucket: Bucket; range: { from: string; to: string };
  /** Link that switches to a workspace (and optionally one of its calls). */
  openHref: (workspaceId: string, callId?: string) => string;
}) {
  const { s, p, workspaces: ws } = d;
  const delta = (a: number | null | undefined, b: number | null | undefined) => (p ? pctDelta(a ?? null, b ?? null) : null);
  const active = ws.filter((w) => w.s.total > 0);
  const counts = { good: 0, watch: 0, critical: 0, idle: 0 } as Record<HealthLevel, number>;
  for (const w of ws) counts[w.health.level]++;
  const color = new Map(ws.map((w, i) => [w.name, SLOTS[i % SLOTS.length]]));
  const afterHours = ws.reduce((a, w) => a + w.s.after_hours_calls, 0);

  // Calls over time, stacked by workspace.
  const count = METRICS.find((m) => m.id === "call_count")!;
  const vol = timeSeries(d.calls, count, "count", bucket, range, d.timezone, "workspace");
  const xLabels = vol.x.map((x) => (bucket === "month" ? x : x.slice(5)));

  const byCalls = [...ws].sort((a, b) => b.s.total - a.s.total);
  const ranked = (pick: (w: WorkspaceStats) => number | null) => active.map((w) => ({ w, v: pick(w) })).filter((r) => r.v != null).sort((a, b) => b.v! - a.v!);
  const success = ranked((w) => (w.s.success_rate == null ? null : Math.round(w.s.success_rate * 1000) / 10));
  const latency = ranked((w) => w.s.e2e_latency_ms.median);
  const human = ranked((w) => w.hl.avg);
  const sentimentKeys = ["Positive", "Neutral", "Negative"];
  const subs = (["voice", "timing", "flow", "listening", "accuracy"] as const).filter((k) => d.hl.sub[k] != null);

  return (
    <div className="space-y-12">
      {/* ── Hero ── */}
      <section className="space-y-5" aria-labelledby="portfolio">
        <h2 id="portfolio" className="sr-only">Portfolio totals</h2>
        <div className="flex gap-3.5 items-start">
          <span className="mt-1 h-7 w-7 shrink-0 rounded-lg bg-zinc-900 grid place-items-center" aria-hidden>
            <svg className="h-3.5 w-3.5 text-brand" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2 1.9 5.6a3 3 0 0 0 1.9 1.9L21.4 11.4 15.8 13.3a3 3 0 0 0-1.9 1.9L12 20.8l-1.9-5.6a3 3 0 0 0-1.9-1.9L2.6 11.4l5.6-1.9a3 3 0 0 0 1.9-1.9Z" /></svg>
          </span>
          <p className="text-[19px] sm:text-[21px] leading-[1.45] tracking-[-0.012em] text-zinc-500 max-w-4xl">
            Across <b className="font-medium text-zinc-900">{ws.length} workspace{ws.length === 1 ? "" : "s"}</b> and{" "}
            <b className="font-medium text-zinc-900">{d.agents.length} agent{d.agents.length === 1 ? "" : "s"}</b>, your AI handled{" "}
            <b className="font-medium text-zinc-900">{s.total.toLocaleString()} calls</b> ({s.total_talk_min.toFixed(0)} minutes on the phone).{" "}
            <b className="font-medium text-zinc-900">{fmtPct(s.success_rate)}</b> of customer calls ended well
            {counts.critical + counts.watch > 0
              ? <>, and <b className="font-medium text-rose-600">{counts.critical + counts.watch} workspace{counts.critical + counts.watch === 1 ? "" : "s"}</b> need{counts.critical + counts.watch === 1 ? "s" : ""} a look.</>
              : <>. Every active workspace looks healthy.</>}
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          <Kpi label="Total calls" value={s.total.toLocaleString()} delta={delta(s.total, p?.total)} sub={`${active.length} of ${ws.length} workspaces active`} />
          <Kpi label="Success rate" value={fmtPct(s.success_rate)} delta={delta(s.success_rate, p?.success_rate)} sub={`${s.good_outcomes} of ${s.customer_calls} customer calls`} />
          <Kpi label="Picked up" value={fmtPct(s.picked_up_rate)} delta={delta(s.picked_up_rate, p?.picked_up_rate)} sub={`${fmtPct(s.voicemail_rate)} voicemail`} />
          <Kpi label="Transfers connected" value={fmtPct(s.transfer_success_rate)} sub={`${s.transfer_ok} of ${s.transfer_attempts} hand-offs`} delta={delta(s.transfer_success_rate, p?.transfer_success_rate)} />
          <Kpi label="Median latency" value={fmtMs(s.e2e_latency_ms.median)} tone={(s.e2e_latency_ms.median ?? 0) > 1400 ? "bad" : undefined}
            delta={delta(s.e2e_latency_ms.median, p?.e2e_latency_ms.median)} deltaGoodWhen="down" sub={`p90 ${fmtMs(s.e2e_p90_latency_ms.median)}`} />
          <Kpi label="Avg call length" value={fmtDur(s.duration_s.avg)} delta={delta(s.duration_s.avg, p?.duration_s.avg)} sub={`${afterHours} after-hours calls`} />
          <Kpi label="Total cost" value={fmtMoney(s.cost_cents.sum)} delta={delta(s.cost_cents.sum, p?.cost_cents.sum)} deltaGoodWhen="down" sub={`${fmtMoney(s.cost_per_good_outcome_cents)} per good outcome`} />
          <Kpi label="Human score" value={d.hl.avg ?? "—"} unit={d.hl.avg == null ? undefined : "/100"} sub={d.hl.analyzed ? `${d.hl.analyzed} calls reviewed` : "No calls reviewed yet"} />
        </div>
      </section>

      {/* ── Health ── */}
      <section className="space-y-5" aria-labelledby="health">
        <SectionHead id="health" title="Workspace health" sub="Each workspace is checked for slow replies, low success, unhappy callers, errors and robotic-sounding calls." />
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-5">
          <Card title="Status" sub={`${ws.length} workspaces`}>
            <div className="grid grid-cols-2 gap-2.5">
              {(["good", "watch", "critical", "idle"] as const).map((k) => (
                <div key={k} className="rounded-lg border border-zinc-200/80 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[12px] text-zinc-500"><span className={cx("h-2 w-2 rounded-full", HEALTH[k].dot)} aria-hidden />{HEALTH[k].label}</div>
                  <div className="tabular text-2xl font-semibold text-zinc-900 mt-1">{counts[k]}</div>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Needs attention" sub="Most serious first">
            {d.alerts.length ? (
              <ul className="divide-y divide-zinc-100 -my-1">
                {d.alerts.slice(0, 8).map((a, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className={cx("h-2 w-2 rounded-full shrink-0", a.level === "critical" ? "bg-rose-500" : "bg-amber-500")} aria-hidden />
                    <span className="font-medium text-zinc-900 shrink-0 max-w-[40%] truncate">{a.workspace}</span>
                    <span className="text-zinc-600 min-w-0 flex-1">{a.text}</span>
                    <Link href={openHref(a.workspaceId)} className="shrink-0 text-[12.5px] font-medium text-zinc-500 hover:text-zinc-900">Open →</Link>
                  </li>
                ))}
                {d.alerts.length > 8 && <li className="pt-2.5 text-[12.5px] text-zinc-500">+{d.alerts.length - 8} more in the table below.</li>}
              </ul>
            ) : (
              <p className="text-sm text-zinc-500">Nothing needs attention. Every workspace with calls is within its normal range.</p>
            )}
          </Card>
        </div>
      </section>

      {/* ── Comparison table ── */}
      <section className="space-y-5" aria-labelledby="compare">
        <SectionHead id="compare" title="Workspaces side by side" sub="Click a workspace to open its own Analytics. Changes compare with the previous period of the same length." />
        <div className="overflow-x-auto rounded-xl border border-zinc-200/80">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="bg-zinc-50/80 text-[12px] text-zinc-500">
              <tr className="text-left">
                <Th>Workspace</Th><Th>Health</Th><Th right>Calls</Th><Th right>Success</Th><Th right>Picked up</Th><Th right>Transfers</Th>
                <Th right>Avg length</Th><Th right>Latency p50</Th><Th right>Negative</Th><Th right>Human score</Th><Th right>Cost</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {byCalls.map((w) => (
                <tr key={w.id} className="hover:bg-zinc-50/60 align-top">
                  <td className="px-3.5 py-3">
                    <Link href={openHref(w.id)} className="group flex items-center gap-2.5 min-w-0">
                      <span className="h-6 w-6 shrink-0 rounded-md grid place-items-center text-[11px] font-semibold text-white" style={{ background: `var(${color.get(w.name)})` }} aria-hidden>{w.name.trim().slice(0, 1).toUpperCase()}</span>
                      <span className="min-w-0">
                        <span className="block font-medium text-zinc-900 group-hover:underline underline-offset-2 truncate max-w-[220px]">{w.name}</span>
                        <span className="block text-[11.5px] text-zinc-500">{w.agents} agent{w.agents === 1 ? "" : "s"}{w.sample ? " · sample" : ""}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-3.5 py-3">
                    <HealthPill level={w.health.level} />
                    {w.health.reasons[0] && w.health.level !== "idle" && <div className="text-[11.5px] text-zinc-500 mt-1 max-w-[220px]">{w.health.reasons[0]}</div>}
                  </td>
                  <NumCell v={w.s.total.toLocaleString()} d={w.p ? pctDelta(w.s.total, w.p.total) : null} />
                  <NumCell v={fmtPct(w.s.success_rate)} d={w.p ? pctDelta(w.s.success_rate, w.p.success_rate) : null} />
                  <NumCell v={fmtPct(w.s.picked_up_rate)} />
                  <NumCell v={w.s.transfer_attempts ? `${fmtPct(w.s.transfer_success_rate)}` : "—"} sub={w.s.transfer_attempts ? `${w.s.transfer_ok}/${w.s.transfer_attempts}` : undefined} />
                  <NumCell v={fmtDur(w.s.duration_s.avg)} />
                  <NumCell v={fmtMs(w.s.e2e_latency_ms.median)} d={w.p ? pctDelta(w.s.e2e_latency_ms.median, w.p.e2e_latency_ms.median) : null} goodWhen="down" bad={(w.s.e2e_latency_ms.median ?? 0) > 1400} />
                  <NumCell v={fmtPct(w.negativeRate)} bad={(w.negativeRate ?? 0) > 0.15} />
                  <NumCell v={w.hl.avg == null ? "—" : String(w.hl.avg)} sub={w.hl.analyzed ? `${w.hl.analyzed} reviewed` : undefined} bad={w.hl.avg != null && w.hl.avg < 65} />
                  <NumCell v={fmtMoney(w.s.cost_cents.sum)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Comparison charts ── */}
      <section className="space-y-5" aria-labelledby="perf">
        <SectionHead id="perf" title="Performance by workspace" />
        <div className="grid lg:grid-cols-3 gap-5">
          <Card title="Call volume" sub={`Per ${bucket}, stacked by workspace`} className="lg:col-span-2">
            <Chart kind="stacked" labels="none" ariaLabel="Calls over time by workspace" categories={xLabels}
              series={vol.series.map((sr) => ({ name: sr.name, data: sr.data, color: color.get(sr.name) }))} />
          </Card>
          <Card title="Share of calls">
            {active.length ? (
              <Chart kind="donut" legendPosition="bottom" ariaLabel="Share of calls by workspace" categories={byCalls.filter((w) => w.s.total).map((w) => w.name)}
                series={[{ name: "Calls", data: byCalls.filter((w) => w.s.total).map((w) => w.s.total) }]} sliceColors={byCalls.filter((w) => w.s.total).map((w) => color.get(w.name)!)} />
            ) : <NoData />}
          </Card>
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <Card title="Success rate" sub="Good outcomes ÷ real customer calls">
            {success.length ? <Chart kind="bar" unit="%" ariaLabel="Success rate by workspace" categories={success.map((r) => r.w.name)}
              series={[{ name: "Success rate", data: success.map((r) => r.v), color: "--s3" }]} height={Math.max(160, success.length * 38)} /> : <NoData />}
          </Card>
          <Card title="Response latency" sub="Median end-to-end latency per call (lower is better)">
            {latency.length ? <Chart kind="bar" unit="ms" ariaLabel="Latency by workspace" categories={latency.map((r) => r.w.name)}
              series={[{ name: "Median latency", data: latency.map((r) => r.v), color: "--s2" }]} height={Math.max(160, latency.length * 38)} /> : <NoData />}
          </Card>
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <Card title="Caller sentiment" sub="How callers felt, per workspace">
            {active.length ? <Chart kind="stacked" ariaLabel="Sentiment by workspace" categories={active.map((w) => w.name)}
              series={sentimentKeys.map((k) => ({ name: k, data: active.map((w) => w.s.by_sentiment[k] ?? 0), color: SENTIMENT_COLOR[k] }))} /> : <NoData />}
          </Card>
          <Card title="Cost" sub="Combined Retell cost per workspace">
            {active.length ? <Chart kind="bar" unit="$" ariaLabel="Cost by workspace" categories={byCalls.filter((w) => w.s.total).map((w) => w.name)}
              series={[{ name: "Cost", data: byCalls.filter((w) => w.s.total).map((w) => Math.round(w.s.cost_cents.sum) / 100), color: "--s7" }]} height={Math.max(160, active.length * 38)} /> : <NoData />}
          </Card>
        </div>
      </section>

      {/* ── Voice & audio ── */}
      <section className="space-y-5" aria-labelledby="audio">
        <SectionHead id="audio" title="Voice & audio quality" sub="Measured from the call recordings: pitch movement, speaking pace, flat (monotone) sentences, plus the listening AI's naturalness rating." />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          <Kpi label="Voice naturalness" value={d.audio.mos == null ? "—" : d.audio.mos.toFixed(1)} unit={d.audio.mos == null ? undefined : "/5"} sub={d.audio.listenedCalls ? `${d.audio.listenedCalls} calls listened to` : "Listening check not run yet"} />
          <Kpi label="Pitch movement" value={d.audio.pitchSpreadSt == null ? "—" : d.audio.pitchSpreadSt.toFixed(1)} unit={d.audio.pitchSpreadSt == null ? undefined : "st"} sub="median per sentence (more = livelier)" />
          <Kpi label="Speaking pace" value={d.audio.rateWps == null ? "—" : d.audio.rateWps.toFixed(1)} unit={d.audio.rateWps == null ? undefined : "w/s"} sub="words per second (≈2.5 is natural)" />
          <Kpi label="Monotone sentences" value={fmtPct(d.audio.monotoneShare)} tone={(d.audio.monotoneShare ?? 0) > 0.3 ? "bad" : undefined} sub={`${d.audio.measured} recordings measured`} />
          <Kpi label="Robotic moments" value={d.hl.roboticPerCall ?? "—"} sub="per reviewed call" />
          <Kpi label="Mistakes" value={d.hl.mistakesPerCall ?? "—"} sub="per reviewed call" tone={(d.hl.mistakesPerCall ?? 0) > 1 ? "bad" : undefined} />
          <Kpi label="Audio issues heard" value={d.audio.audioIssuesPerCall == null ? "—" : d.audio.audioIssuesPerCall.toFixed(1)} sub="glitches, mispronunciations per call" />
          <Kpi label="Overtalk / dead air" value={`${fmtPct(s.conversation.avg_overtalk_pct, 1)} / ${fmtPct(s.conversation.avg_dead_air_pct)}`} sub="share of call time" />
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <Card title="Human score by workspace" sub="0–100, how human each agent sounds">
            {human.length ? <Chart kind="bar" ariaLabel="Human score by workspace" categories={human.map((r) => r.w.name)}
              series={[{ name: "Human score", data: human.map((r) => r.v), color: "--s1" }]} height={Math.max(160, human.length * 38)} />
              : <NoData text="No calls have been reviewed for human-likeness in this period yet." />}
          </Card>
          <Card title="Where the voice falls short" sub="Average sub-scores across all workspaces">
            {subs.length ? <Chart kind="column" ariaLabel="Human-likeness sub-scores" categories={subs.map((k) => k[0].toUpperCase() + k.slice(1))}
              series={[{ name: "Score", data: subs.map((k) => d.hl.sub[k]), color: "--s3" }]} /> : <NoData text="Sub-scores appear once calls are reviewed." />}
          </Card>
        </div>
        <div className="overflow-x-auto rounded-xl border border-zinc-200/80">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-zinc-50/80 text-[12px] text-zinc-500">
              <tr className="text-left">
                <Th>Workspace</Th><Th right>Reviewed</Th><Th right>Human score</Th><Th right>Naturalness</Th><Th right>Pitch movement</Th>
                <Th right>Pace</Th><Th right>Monotone</Th><Th right>Robotic / call</Th><Th right>Mistakes / call</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {byCalls.map((w) => (
                <tr key={w.id} className="hover:bg-zinc-50/60">
                  <td className="px-3.5 py-2.5"><Link href={openHref(w.id)} className="font-medium text-zinc-900 hover:underline underline-offset-2">{w.name}</Link></td>
                  <NumCell v={`${w.hl.analyzed}`} sub={w.s.total ? `of ${w.s.total}` : undefined} />
                  <NumCell v={w.hl.avg == null ? "—" : String(w.hl.avg)} bad={w.hl.avg != null && w.hl.avg < 65} />
                  <NumCell v={w.audio.mos == null ? "—" : `${w.audio.mos.toFixed(1)}/5`} bad={w.audio.mos != null && w.audio.mos < 3} />
                  <NumCell v={w.audio.pitchSpreadSt == null ? "—" : `${w.audio.pitchSpreadSt.toFixed(1)} st`} />
                  <NumCell v={w.audio.rateWps == null ? "—" : `${w.audio.rateWps.toFixed(1)} w/s`} />
                  <NumCell v={fmtPct(w.audio.monotoneShare)} bad={(w.audio.monotoneShare ?? 0) > 0.3} />
                  <NumCell v={w.hl.roboticPerCall == null ? "—" : String(w.hl.roboticPerCall)} />
                  <NumCell v={w.hl.mistakesPerCall == null ? "—" : String(w.hl.mistakesPerCall)} bad={(w.hl.mistakesPerCall ?? 0) > 1} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Agents ── */}
      <section className="space-y-5" aria-labelledby="agents">
        <SectionHead id="agents" title="Agent leaderboard" sub="Every agent in every workspace, busiest first." />
        <AgentTable rows={d.agents} openHref={openHref} />
      </section>
    </div>
  );
}

function AgentTable({ rows, openHref }: { rows: AgentRow[]; openHref: (ws: string) => string }) {
  if (!rows.length) return <NoData text="No agent took calls in this period." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200/80">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-zinc-50/80 text-[12px] text-zinc-500">
          <tr className="text-left">
            <Th>Agent</Th><Th>Workspace</Th><Th right>Calls</Th><Th right>Success</Th><Th right>Picked up</Th>
            <Th right>Avg length</Th><Th right>Latency p50</Th><Th right>Negative</Th><Th right>Human score</Th><Th right>Cost</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.slice(0, 50).map((r) => (
            <tr key={r.key} className="hover:bg-zinc-50/60">
              <td className="px-3.5 py-2.5 font-medium text-zinc-900 max-w-[240px] truncate">{r.agent}</td>
              <td className="px-3.5 py-2.5"><Link href={openHref(r.workspaceId)} className="text-zinc-600 hover:text-zinc-900 hover:underline underline-offset-2">{r.workspace}</Link></td>
              <NumCell v={r.calls.toLocaleString()} />
              <NumCell v={fmtPct(r.successRate)} bad={r.successRate != null && r.successRate < 0.5} />
              <NumCell v={fmtPct(r.pickedUpRate)} />
              <NumCell v={fmtDur(r.avgDurationS)} />
              <NumCell v={fmtMs(r.latencyMs)} bad={(r.latencyMs ?? 0) > 1400} />
              <NumCell v={fmtPct(r.negativeRate)} bad={(r.negativeRate ?? 0) > 0.15} />
              <NumCell v={r.humanScore == null ? "—" : String(r.humanScore)} bad={r.humanScore != null && r.humanScore < 65} />
              <NumCell v={fmtMoney(r.costCents)} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionHead({ id, title, sub }: { id: string; title: string; sub?: string }) {
  return (
    <div className="border-t border-zinc-200/80 pt-8">
      <h2 id={id} className="section-title">{title}</h2>
      {sub && <p className="text-[13px] text-zinc-500 mt-1 max-w-3xl">{sub}</p>}
    </div>
  );
}

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th scope="col" className={cx("px-3.5 py-2.5 font-medium whitespace-nowrap", right && "text-right")}>{children}</th>;
}

function NumCell({ v, sub, d, goodWhen = "up", bad }: { v: string; sub?: string; d?: number | null; goodWhen?: "up" | "down"; bad?: boolean }) {
  return (
    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
      <div className={cx("tabular font-medium", bad ? "text-rose-600" : "text-zinc-900")}>{v}</div>
      {(sub || (d != null && Number.isFinite(d))) && (
        <div className="text-[11.5px] text-zinc-500 mt-0.5 flex justify-end items-center gap-1.5">
          {d != null && Number.isFinite(d) && <Delta value={d} goodWhen={goodWhen} />}
          {sub}
        </div>
      )}
    </td>
  );
}

function NoData({ text = "No calls in this period." }: { text?: string }) {
  return <p className="text-sm text-zinc-500 py-6 text-center">{text}</p>;
}
