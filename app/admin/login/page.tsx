import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/auth/guards";
import { AuthExperience } from "@/components/auth/AuthExperience";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const user = await getCurrentAdmin();
  if (user) {
    redirect("/admin");
  }

  const params = await searchParams;
  return <AuthExperience initialAuthError={params.auth_error} />;
}
