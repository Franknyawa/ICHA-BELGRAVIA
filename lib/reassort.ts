import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { aujourdhuiISO, ajouterJours, debutJour } from "@/lib/dates";

/**
 * Nouveau client / réassort.
 *  - Une commande ANNULÉE (entièrement créditée par une facture retour) ne compte nulle part.
 *  - La 1re commande d'un point de vente (par date de commande, puis de saisie) est « Nouveau client » ;
 *    toutes les suivantes sont du « Réassort ».
 *  - Le « Client divers » n'a ni badge ni statistique : chaque vente y est ponctuelle.
 */
export const COMMANDE_ANNULEE_SQL = Prisma.sql`(montant_total > 0 AND avoirs_total >= montant_total)`;

/** Parmi ces points de vente, l'id de la première commande (non annulée) de chacun. */
export async function premieresCommandes(pointVenteIds: string[]): Promise<Set<string>> {
  if (pointVenteIds.length === 0) return new Set();
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON (c.point_vente_id) c.id
    FROM commandes c JOIN points_vente p ON p.id = c.point_vente_id
    WHERE c.point_vente_id IN (${Prisma.join(pointVenteIds)}) AND p.est_divers = false
      AND NOT (c.montant_total > 0 AND c.avoirs_total >= c.montant_total)
    ORDER BY c.point_vente_id, c.date_commande ASC, c.created_at ASC, c.id ASC`;
  return new Set(rows.map((r) => r.id));
}

export type Periode = "7" | "30" | "tout";

export type LigneReassort = {
  commercialId: string;
  nom: string;
  commandes: number;
  nouveaux: number;
  reassorts: number;
  pctReassort: number;
  clientsRecommandes: number;
  clientsBase: number;
  pctRecommande: number;
};

export type StatsReassort = {
  periode: Periode;
  general: { commandes: number; nouveaux: number; reassorts: number; pctReassort: number };
  anciens: { base: number; recommandes: number; pct: number };
  parCommercial: LigneReassort[];
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export async function statsReassort(periode: Periode): Promise<StatsReassort> {
  const rows = await prisma.$queryRaw<{ id: string; pv: string; com: string; date: Date }[]>`
    SELECT c.id, c.point_vente_id AS pv, c.commercial_id AS com, c.date_commande AS date
    FROM commandes c JOIN points_vente p ON p.id = c.point_vente_id
    WHERE p.est_divers = false AND NOT (c.montant_total > 0 AND c.avoirs_total >= c.montant_total)
    ORDER BY c.date_commande ASC, c.created_at ASC, c.id ASC`;

  const debut = periode === "tout" ? null : debutJour(ajouterJours(aujourdhuiISO(), -(Number(periode) - 1)));
  const dansPeriode = (d: Date) => !debut || d >= debut;

  const premiere = new Map<string, string>(); // pv -> id de la 1re commande
  const parPv = new Map<string, { id: string; com: string; date: Date }[]>();
  for (const r of rows) {
    if (!premiere.has(r.pv)) premiere.set(r.pv, r.id);
    const l = parPv.get(r.pv) ?? [];
    l.push({ id: r.id, com: r.com, date: r.date });
    parPv.set(r.pv, l);
  }
  const estPremiere = new Set(premiere.values());

  // Général
  const dans = rows.filter((r) => dansPeriode(r.date));
  const nouveaux = dans.filter((r) => estPremiere.has(r.id)).length;
  const reassorts = dans.length - nouveaux;

  // Anciens clients : ceux dont la 1re commande précède la période (tout : tous, « recommandé » = 2 commandes ou plus).
  let base = 0;
  let recommandes = 0;
  for (const [, l] of parPv) {
    if (debut) {
      if (l[0].date < debut) {
        base += 1;
        if (l.some((o) => o.date >= debut)) recommandes += 1;
      }
    } else {
      base += 1;
      if (l.length >= 2) recommandes += 1;
    }
  }

  // Par commercial
  const parCom = new Map<string, { commandes: number; nouveaux: number; clients: Map<string, Date[]> }>();
  for (const r of rows) {
    const c = parCom.get(r.com) ?? { commandes: 0, nouveaux: 0, clients: new Map() };
    if (dansPeriode(r.date)) {
      c.commandes += 1;
      if (estPremiere.has(r.id)) c.nouveaux += 1;
    }
    const d = c.clients.get(r.pv) ?? [];
    d.push(r.date);
    c.clients.set(r.pv, d);
    parCom.set(r.com, c);
  }

  const users = await prisma.user.findMany({
    where: { role: "COMMERCIAL", OR: [{ actif: true }, { id: { in: [...parCom.keys()] }, identifiant: "vente-bureau" }] },
    select: { id: true, nom: true, prenom: true, identifiant: true },
  });
  const parCommercial: LigneReassort[] = users.map((u) => {
    const c = parCom.get(u.id) ?? { commandes: 0, nouveaux: 0, clients: new Map<string, Date[]>() };
    let b = 0;
    let rec = 0;
    for (const [, dates] of c.clients) {
      if (debut) {
        if (dates[0] < debut) {
          b += 1;
          if (dates.some((d) => d >= debut)) rec += 1;
        }
      } else {
        b += 1;
        if (dates.length >= 2) rec += 1;
      }
    }
    return {
      commercialId: u.id,
      nom: u.identifiant === "vente-bureau" ? "Vente au bureau" : `${u.prenom} ${u.nom}`.trim(),
      commandes: c.commandes,
      nouveaux: c.nouveaux,
      reassorts: c.commandes - c.nouveaux,
      pctReassort: pct(c.commandes - c.nouveaux, c.commandes),
      clientsRecommandes: rec,
      clientsBase: b,
      pctRecommande: pct(rec, b),
    };
  });
  parCommercial.sort((a, b) => b.commandes - a.commandes || a.nom.localeCompare(b.nom, "fr"));

  return {
    periode,
    general: { commandes: dans.length, nouveaux, reassorts, pctReassort: pct(reassorts, dans.length) },
    anciens: { base, recommandes, pct: pct(recommandes, base) },
    parCommercial,
  };
}
