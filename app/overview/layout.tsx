import { redirect } from "next/navigation";
import { SAMPLE_ID, gateActive, listWorkspaces, storeProblem } from "@/lib/live/conn";
import { isSignedIn, passwordConfigured } from "@/lib/auth/gate";
import { AppProvider } from "@/components/context/AppContext";
import AppShell, { SyncStatus } from "@/components/navigation/AppShell";

export const dynamic = "force-dynamic";

/** The "Overview" workspace: every workspace's calls on one dashboard. */
export default async function OverviewLayout({ children }: { children: React.ReactNode }) {
  if (gateActive() && passwordConfigured() && !(await isSignedIn())) redirect("/unlock?next=/overview");
  const created = await listWorkspaces();
  const overview = { name: "Overview", slug: "overview", logo_url: null };
  const sample = { name: "Open Water Marine", slug: SAMPLE_ID, logo_url: null };
  const all = [overview, sample, ...created.map((w) => ({ name: w.name, slug: w.id, logo_url: null }))];
  return (
    <AppProvider initialRole="admin" workspaceId="demo" live={created.length > 0}>
      <AppShell
        basePath="/overview"
        logoHref="/overview"
        current={overview}
        workspaces={all}
        createProblem={storeProblem()}
        demo
        canLogOut={gateActive() && passwordConfigured()}
        status={created.length
          ? <SyncStatus syncedAt={null} label={`${created.length} workspace${created.length === 1 ? "" : "s"}`} note="Live" />
          : <SyncStatus syncedAt={null} idle label="Sample data" note="No workspaces yet" />}
        account={{ name: "Inclusive Staffing", email: "admin@inclusivestaffing.com" }}
      >
        {children}
      </AppShell>
    </AppProvider>
  );
}
