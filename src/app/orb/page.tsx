import { redirect } from "next/navigation";

export default function OrbRedirect() {
  redirect("/chart?module=orb");
}