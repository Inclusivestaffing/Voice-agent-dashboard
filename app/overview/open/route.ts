import { NextResponse, type NextRequest } from "next/server";
import { SAMPLE_ID, gateActive, listWorkspaces, setActiveWorkspace } from "@/lib/live/conn";
import { isSignedIn, passwordConfigured } from "@/lib/auth/gate";

export const dynamic = "force-dynamic";

const WS_ID = /^(sample|ws_[a-z0-9]{1,24})$/;
const CALL_ID = /^[A-Za-z0-9_-]{1,128}$/;
const KEEP = ["range", "from", "to", "ft", "tt"];

/**
 * From the Overview, open one workspace (or one of its calls): make it the active workspace and
 * go to its Analytics or Call History, keeping the date range. Only relative redirects.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const ws = sp.get("ws") ?? "";
  const call = sp.get("call");
  if (gateActive() && passwordConfigured() && !(await isSignedIn())) return NextResponse.redirect(new URL("/unlock", req.url));
  if (!WS_ID.test(ws) || (ws !== SAMPLE_ID && !(await listWorkspaces()).some((w) => w.id === ws))) {
    return NextResponse.redirect(new URL("/overview", req.url));
  }
  await setActiveWorkspace(ws);
  const qs = new URLSearchParams();
  for (const k of KEEP) { const v = sp.get(k); if (v && v.length <= 40) qs.set(k, v); }
  // The sample's calls only exist in its own window; let /demo pick it.
  if (ws === SAMPLE_ID) for (const k of KEEP) qs.delete(k);
  if (call && CALL_ID.test(call)) {
    qs.set("call", call);
    return NextResponse.redirect(new URL(`/demo/calls?${qs}`, req.url));
  }
  return NextResponse.redirect(new URL(`/demo${qs.toString() ? `?${qs}` : ""}`, req.url));
}
