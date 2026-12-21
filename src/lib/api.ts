import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { canPerform, type Action, type AuthUser } from "@/lib/auth/rbac";

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status });
}

export function jsonError(message: string, status = 400, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

export async function requireSession(action?: Action): Promise<
  { ok: true; user: AuthUser } | { ok: false; response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return { ok: false, response: jsonError("Authentication required", 401) };
  }
  if (action && !canPerform(user, action)) {
    return {
      ok: false,
      response: jsonError(`You do not have permission for ${action}`, 403),
    };
  }
  return { ok: true, user };
}
