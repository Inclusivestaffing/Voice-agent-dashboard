import { redirect } from "next/navigation";

/** Settings belong to a single workspace; open the current one's. */
export default function OverviewSettings() {
  redirect("/demo/settings");
}
