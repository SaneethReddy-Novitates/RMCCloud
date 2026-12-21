import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (
    user.roles.every((r) => r === "DRIVER" || r === "FIELD_OFFICER")
  ) {
    redirect("/m");
  }
  if (user.roles.length === 1 && user.roles[0] === "BATCHING_OPERATOR") {
    redirect("/batch-queue");
  }
  if (user.roles.length === 1 && user.roles[0] === "PLANT_STORES") {
    redirect("/stock");
  }
  redirect("/dispatch");
}
