import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aAcces } from "@/lib/permissions";
import { calculerPerformances } from "@/lib/performances";

export const dynamic = "force-dynamic";

/** Performances détaillées de chaque commercial (aujourd'hui, semaine, mois) — tableau de bord admin. */
export async function GET() {
  const session = await getSession();
  if (!aAcces(session, "tableau_de_bord")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });
  return NextResponse.json({ lignes: await calculerPerformances() });
}
