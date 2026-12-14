import { redirect } from "next/navigation";

export default function BiasRedirect() {
  redirect("/chart?module=bias");
}