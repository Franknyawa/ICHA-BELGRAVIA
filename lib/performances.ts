import { prisma } from "@/lib/prisma";
import { aujourdhuiISO, ajouterJours, debutJour } from "@/lib/dates";
import { encaisseParCommande } from "@/lib/caisse";
import { enBouteilles } from "@/lib/quantites";

export type Mesures = {
  visites: number;
  nouveauxPv: number;
  commandes: number;
  cartons: number;
  bouteilles: number;
  chiffreAffaires: number;
  encaisse: number;
  /** Reste à encaisser sur les commandes de la période (jamais négatif). */
  resteAEncaisser: number;
};

export type PerformanceCommercial = {
  commercial: { id: string; nom: string; prenom: string };
  jour: Mesures;
  semaine: Mesures;
  mois: Mesures;
  /** Commandes saisies et pas encore validées par le bureau (tout le mois). */
  enAttente: { commandes: number; montant: number };
  objectifMois: { chiffreAffaires: number; cartons: number; commandes: number; visites: number; nouveauxPv: number };
  /** Part du mois écoulée (0..1), pour situer le rythme. */
  avancementMois: number;
};

const vide = (): Mesures => ({ visites: 0, nouveauxPv: 0, commandes: 0, cartons: 0, bouteilles: 0, chiffreAffaires: 0, encaisse: 0, resteAEncaisser: 0 });

/**
 * Performances détaillées par commercial sur trois périodes (aujourd'hui, semaine en cours
 * à partir de lundi, mois en cours), heure du Cameroun.
 * Chiffre d'affaires, cartons, commandes : commandes validées (à livrer + livrées) — même règle
 * que les objectifs. Nouveaux PV : recensements hors client divers. Visites : visites terrain.
 */
export async function calculerPerformances(commercialId?: string): Promise<PerformanceCommercial[]> {
  const aujourdhui = aujourdhuiISO();
  const dJour = debutJour(aujourdhui);
  const dDemain = debutJour(ajouterJours(aujourdhui, 1));
  const jourSemaine = new Date(`${aujourdhui}T00:00:00Z`).getUTCDay();
  const dSemaine = debutJour(ajouterJours(aujourdhui, -((jourSemaine + 6) % 7)));
  const dMois = debutJour(`${aujourdhui.slice(0, 8)}01`);
  const depuis = dSemaine < dMois ? dSemaine : dMois;
  const moisCle = aujourdhui.slice(0, 7);
  const [a, m] = moisCle.split("-").map(Number);
  const joursDuMois = new Date(a, m, 0).getDate();

  const [commerciaux, objectifs, commandes, enAttente, visites, pvs] = await Promise.all([
    prisma.user.findMany({
      where: { role: "COMMERCIAL", actif: true, ...(commercialId ? { id: commercialId } : {}) },
      select: { id: true, nom: true, prenom: true },
      orderBy: { nom: "asc" },
    }),
    prisma.objectifCommercial.findMany({ where: { mois: moisCle, ...(commercialId ? { commercialId } : {}) } }),
    prisma.commande.findMany({
      where: { statut: { not: "NON_TRAITEE" }, dateCommande: { gte: depuis, lt: dDemain }, ...(commercialId ? { commercialId } : {}) },
      select: { id: true, commercialId: true, dateCommande: true, montantTotal: true, lignes: { select: { quantite: true } } },
    }),
    prisma.commande.groupBy({
      by: ["commercialId"],
      where: { statut: "NON_TRAITEE", archiveeLe: null, dateCommande: { gte: dMois, lt: dDemain }, ...(commercialId ? { commercialId } : {}) },
      _count: { _all: true },
      _sum: { montantTotal: true },
    }),
    prisma.visite.findMany({
      where: { dateVisite: { gte: depuis, lt: dDemain }, ...(commercialId ? { commercialId } : {}) },
      select: { commercialId: true, dateVisite: true },
    }),
    prisma.pointVente.findMany({
      where: { estDivers: false, createdAt: { gte: depuis, lt: dDemain }, ...(commercialId ? { createdById: commercialId } : {}) },
      select: { createdById: true, createdAt: true },
    }),
  ]);
  const encaisse = await encaisseParCommande(commandes.map((c) => c.id));

  /** Périodes qui contiennent une date : le mois contient la semaine seulement s'ils se chevauchent. */
  const periodesDe = (d: Date): ("jour" | "semaine" | "mois")[] => {
    const p: ("jour" | "semaine" | "mois")[] = [];
    if (d >= dJour) p.push("jour");
    if (d >= dSemaine) p.push("semaine");
    if (d >= dMois) p.push("mois");
    return p;
  };

  const perf = new Map<string, { jour: Mesures; semaine: Mesures; mois: Mesures }>();
  const de = (id: string) => {
    let x = perf.get(id);
    if (!x) perf.set(id, (x = { jour: vide(), semaine: vide(), mois: vide() }));
    return x;
  };
  for (const c of commandes) {
    const cartons = c.lignes.reduce((s, l) => s + l.quantite, 0);
    const ca = Number(c.montantTotal);
    const enc = encaisse.get(c.id) || 0;
    for (const p of periodesDe(c.dateCommande)) {
      const mes = de(c.commercialId)[p];
      mes.commandes += 1;
      mes.cartons += cartons;
      mes.chiffreAffaires += ca;
      mes.encaisse += enc;
      mes.resteAEncaisser += Math.max(0, ca - enc);
    }
  }
  for (const v of visites) for (const p of periodesDe(v.dateVisite)) de(v.commercialId)[p].visites += 1;
  for (const pv of pvs) for (const p of periodesDe(pv.createdAt)) de(pv.createdById)[p].nouveauxPv += 1;

  const obj = new Map(objectifs.map((o) => [o.commercialId, o]));
  const att = new Map(enAttente.map((x) => [x.commercialId, x]));
  const avancementMois = Math.min(1, Number(aujourdhui.slice(8, 10)) / joursDuMois);

  return commerciaux.map((u) => {
    const x = perf.get(u.id) || { jour: vide(), semaine: vide(), mois: vide() };
    for (const mes of [x.jour, x.semaine, x.mois]) mes.bouteilles = enBouteilles(mes.cartons);
    const o = obj.get(u.id);
    const w = att.get(u.id);
    return {
      commercial: u,
      ...x,
      enAttente: { commandes: w?._count._all ?? 0, montant: Number(w?._sum.montantTotal ?? 0) },
      objectifMois: {
        chiffreAffaires: Number(o?.chiffreAffaires ?? 0),
        cartons: o?.cartons ?? 0,
        commandes: o?.commandes ?? 0,
        visites: o?.visites ?? 0,
        nouveauxPv: o?.nouveauxPv ?? 0,
      },
      avancementMois,
    };
  });
}
