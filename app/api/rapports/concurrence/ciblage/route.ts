import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aAcces } from "@/lib/permissions";
import { genererRapportCiblage } from "@/lib/concurrence";

export const dynamic = "force-dynamic";

/** Points de vente (par défaut à fort potentiel) où les marques cibles ont été relevées : fréquence et prix. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!aAcces(session, "rapports")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });

  const p = new URL(req.url).searchParams;
  const liste = (k: string) => (p.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);
  const rapport = await genererRapportCiblage({
    dateFrom: p.get("dateFrom"),
    dateTo: p.get("dateTo"),
    villeId: p.get("villeId"),
    quartier: p.get("quartier")?.trim() || null,
    typeIds: liste("typeIds").slice(0, 50),
    typeMode: p.get("typeMode") === "exclure" ? "exclure" : "inclure",
    potentiel: p.get("potentiel"),
    capacite: p.get("capacite"),
    marques: liste("marques").map((m) => m.slice(0, 40)),
  });
  return NextResponse.json(rapport);
}
