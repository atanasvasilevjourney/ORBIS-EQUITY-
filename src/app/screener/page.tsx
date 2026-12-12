import { redirect } from "next/navigation";

export default function ScreenerPage() {
  redirect("/chart?module=screener-tc2000");
}
