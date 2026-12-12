import { redirect } from "next/navigation";

export default function AnalysisRedirect() {
  redirect("/chart?module=analysis");
}