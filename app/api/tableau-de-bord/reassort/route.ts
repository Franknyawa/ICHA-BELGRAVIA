import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aAcces } from "@/lib/permissions";
import { statsReassort, type Periode } from "@/lib/reassort";

export const dynamic = "force-dynamic";

/** Réassort des clients : pourcentages général, des anciens clients, et par commercial. ?periode=7|30|tout */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!aAcces(session, "tableau_de_bord")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });
  const p = req.nextUrl.searchParams.get("periode");
  const periode: Periode = p === "7" || p === "tout" ? p : "30";
  return NextResponse.json(await statsReassort(periode));
}
