import { getServerSession as nextAuthGetServerSession } from "next-auth";
import { authOptions } from "@/shared/auth/auth";

export async function getServerSession() {
  const session = await nextAuthGetServerSession(authOptions);
  return session?.error === "SessionExpired" ? null : session;
}
