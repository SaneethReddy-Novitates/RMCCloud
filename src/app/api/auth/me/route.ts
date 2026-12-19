import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/session";
import { jsonOk } from "@/lib/api";

export async function GET() {
  const user = await getSessionUser();
  const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  let demoUsers: {
    id: string;
    name: string;
    mobile: string;
    roles: string[];
    language: string;
    companyName: string;
    companyCode: string;
  }[] = [];

  if (isDemo) {
    const rows = await prisma.user.findMany({
      where: { isActive: true },
      include: { company: { select: { name: true, code: true } } },
      orderBy: [{ company: { code: "desc" } }, { mobile: "asc" }],
    });
    demoUsers = rows.map((r) => ({
      id: r.id,
      name: r.name,
      mobile: r.mobile,
      roles: r.roles,
      language: r.language,
      companyName: r.company.name,
      companyCode: r.company.code,
    }));
  }

  return jsonOk({ user, demoMode: isDemo, demoUsers });
}
