import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { aEcriture } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Archive les commandes annulées (entièrement créditées par une facture retour / d'avoir) : elles quittent
 * les commandes en cours et restent consultables dans Archives. Corps : { id } pour une seule, sinon toutes.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!aEcriture(session, "commandes")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });

  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  const n = id
    ? await prisma.$executeRaw`UPDATE commandes SET archivee_le = NOW() WHERE id = ${id} AND archivee_le IS NULL AND montant_total > 0 AND avoirs_total >= montant_total`
    : await prisma.$executeRaw`UPDATE commandes SET archivee_le = NOW() WHERE archivee_le IS NULL AND montant_total > 0 AND avoirs_total >= montant_total`;
  if (id && n === 0) return NextResponse.json({ error: "Cette commande n'est pas annulée (ou déjà archivée)." }, { status: 409 });
  return NextResponse.json({ ok: true, archivees: n });
}
