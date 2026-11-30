import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { calculerPerformances } from "@/lib/performances";

export const dynamic = "force-dynamic";

/** Mes performances détaillées (commercial connecté uniquement). */
export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "COMMERCIAL") return NextResponse.json({ error: "Non autorisé." }, { status: 403 });
  const [ligne] = await calculerPerformances(session.userId);
  return NextResponse.json({ performance: ligne ?? null });
}
