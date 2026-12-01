import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function Home() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    redirect("/workspaces");
  }
  // The all-workspaces Overview is the home page; it picks its own default date range.
  redirect("/overview");
}
