import { prisma } from "@/lib/prisma";
import { intervalleJours } from "@/lib/dates";

export type MarqueConcurrente = {
  nom: string;
  nbPoints: number; // nombre de points de vente où la marque a été relevée
  pourcentage: number; // nbPoints / total des points recensés, en %
  prixMoyen: number | null;
  prixMin: number | null;
  prixMax: number | null;
  nbPrix: number; // relevés de prix pris en compte
};

export type CategorieConcurrence = {
  categorie: "MOUSSEUX" | "RTD" | "NON_CLASSEE";
  libelle: string;
  pointsCouverts: number; // points où au moins une marque de la catégorie est présente
  pourcentageCouverture: number;
  marques: MarqueConcurrente[];
};

export type RapportConcurrence = {
  totalPoints: number;
  categories: CategorieConcurrence[];
};

const LIBELLES = { MOUSSEUX: "Vins mousseux", RTD: "Cocktails / RTD", NON_CLASSEE: "Catégorie non renseignée" } as const;

/** « Moët », « MOET  » et « moet » désignent la même marque. */
export function cleMarque(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const arrondi = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Présence des marques relevées sur le terrain. Chaque point de vente compte une
 * seule fois, d'après sa visite la plus récente dans la période (ce qui est en rayon
 * aujourd'hui, pas la somme de toutes les visites). Les visites archivées sont comptées.
 */
export async function genererRapportConcurrence(f: {
  dateFrom?: string | null;
  dateTo?: string | null;
  villeId?: string | null;
  quartier?: string | null;
  pointVenteId?: string | null;
  // Types d'établissement : "inclure" = uniquement ces types, "exclure" = tous sauf ces types.
  typeIds?: string[];
  typeMode?: "inclure" | "exclure";
  // FORT | MOYEN | FAIBLE | NON_EVALUE : potentiel estimé lors de la dernière visite du point.
  potentiel?: string | null;
}): Promise<RapportConcurrence> {
  const plage = intervalleJours(f.dateFrom, f.dateTo);

  // Un point peut avoir plusieurs types (type principal + types liés) : il correspond
  // dès que l'un d'eux figure dans la sélection.
  const typeIds = (f.typeIds ?? []).filter(Boolean);
  const correspondType = { OR: [{ typeId: { in: typeIds } }, { typesLies: { some: { typeId: { in: typeIds } } } }] };
  // « Tous sauf… » : les points sans type renseigné restent inclus (un NOT SQL les écarterait).
  const sansType = {
    AND: [{ OR: [{ typeId: null }, { typeId: { notIn: typeIds } }] }, { typesLies: { none: { typeId: { in: typeIds } } } }],
  };
  const filtreType = typeIds.length === 0 ? {} : f.typeMode === "exclure" ? sansType : correspondType;

  const visites = await prisma.visite.findMany({
    where: {
      ...(plage ? { dateVisite: plage } : {}),
      ...(f.pointVenteId ? { pointVenteId: f.pointVenteId } : {}),
      pointVente: {
        ...filtreType,
        ...(f.villeId ? { villeId: f.villeId } : {}),
        ...(f.quartier ? { quartier: { contains: f.quartier, mode: "insensitive" as const } } : {}),
      },
    },
    orderBy: { dateVisite: "desc" },
    select: {
      pointVenteId: true,
      potentielEstime: true,
      marquesPresentes: {
        select: { libelleLibre: true, categorie: true, prix: true, marque: { select: { nom: true, categorie: true } } },
      },
    },
  });

  // Dernière visite de chaque point (les visites sont déjà triées de la plus récente à la plus ancienne).
  const derniereParPoint = new Map<string, (typeof visites)[number]>();
  for (const v of visites) if (!derniereParPoint.has(v.pointVenteId)) derniereParPoint.set(v.pointVenteId, v);
  // Filtre « potentiel » : sur le potentiel noté à la dernière visite de chaque point.
  if (f.potentiel && ["FORT", "MOYEN", "FAIBLE", "NON_EVALUE"].includes(f.potentiel)) {
    for (const [id, v] of derniereParPoint) {
      const p = v.potentielEstime ?? "NON_EVALUE";
      if (p !== f.potentiel) derniereParPoint.delete(id);
    }
  }
  const totalPoints = derniereParPoint.size;

  type Agg = { variantes: Map<string, number>; catalogue?: string; points: number; prix: number[] };
  const parCategorie = new Map<CategorieConcurrence["categorie"], Map<string, Agg>>();
  const pointsParCategorie = new Map<CategorieConcurrence["categorie"], number>();

  for (const visite of derniereParPoint.values()) {
    const vusDansPoint = new Set<string>();
    const categoriesDuPoint = new Set<CategorieConcurrence["categorie"]>();

    for (const mp of visite.marquesPresentes) {
      const nomBrut = (mp.marque?.nom ?? mp.libelleLibre ?? "").trim();
      if (!nomBrut) continue;
      const categorie = (mp.categorie ?? mp.marque?.categorie ?? "NON_CLASSEE") as CategorieConcurrence["categorie"];
      const cle = cleMarque(nomBrut);
      const unique = `${categorie}|${cle}`;
      if (vusDansPoint.has(unique)) continue; // une marque comptée une fois par point
      vusDansPoint.add(unique);
      categoriesDuPoint.add(categorie);

      const marques = parCategorie.get(categorie) ?? new Map<string, Agg>();
      parCategorie.set(categorie, marques);
      const agg: Agg = marques.get(cle) ?? { variantes: new Map<string, number>(), points: 0, prix: [] };
      marques.set(cle, agg);
      agg.points += 1;
      if (mp.marque?.nom) agg.catalogue = mp.marque.nom;
      agg.variantes.set(nomBrut, (agg.variantes.get(nomBrut) ?? 0) + 1);
      const prix = mp.prix === null || mp.prix === undefined ? null : Number(mp.prix);
      if (prix !== null && Number.isFinite(prix) && prix > 0) agg.prix.push(prix);
    }
    for (const c of categoriesDuPoint) pointsParCategorie.set(c, (pointsParCategorie.get(c) ?? 0) + 1);
  }

  const ordre: CategorieConcurrence["categorie"][] = ["RTD", "MOUSSEUX", "NON_CLASSEE"];
  const categories: CategorieConcurrence[] = ordre
    .filter((c) => parCategorie.has(c))
    .map((categorie) => {
      const marques: MarqueConcurrente[] = [...parCategorie.get(categorie)!.values()]
        .map((agg) => {
          const nom = agg.catalogue ?? [...agg.variantes.entries()].sort((a, b) => b[1] - a[1])[0][0];
          const nb = agg.prix.length;
          return {
            nom,
            nbPoints: agg.points,
            pourcentage: totalPoints ? arrondi((agg.points / totalPoints) * 100) : 0,
            prixMoyen: nb ? Math.round(agg.prix.reduce((s, p) => s + p, 0) / nb) : null,
            prixMin: nb ? Math.min(...agg.prix) : null,
            prixMax: nb ? Math.max(...agg.prix) : null,
            nbPrix: nb,
          };
        })
        .sort((a, b) => b.nbPoints - a.nbPoints || a.nom.localeCompare(b.nom, "fr"));
      const couverts = pointsParCategorie.get(categorie) ?? 0;
      return {
        categorie,
        libelle: LIBELLES[categorie],
        pointsCouverts: couverts,
        pourcentageCouverture: totalPoints ? arrondi((couverts / totalPoints) * 100) : 0,
        marques,
      };
    });

  return { totalPoints, categories };
}

/* ------------------------------------------------------------------ */
/*  Ciblage : points de vente (fort potentiel) vendant certaines marques */
/* ------------------------------------------------------------------ */

/** Noms alternatifs reconnus pour une marque cible (orthographes courantes sur le terrain). */
const ALIAS_MARQUES: Record<string, string[]> = {
  guinness: ["guinness", "guiness", "guinnes", "ginness"],
  heineken: ["heineken", "heinekken", "heiniken"],
  bavaria: ["bavaria", "baveria"],
  ice: ["ice"],
  "1664": ["1664"],
};

export const MARQUES_CIBLES_DEFAUT = ["Ice", "Guinness", "Bavaria", "Heineken", "1664"];

function motsCles(libelle: string): string[] {
  const k = cleMarque(libelle);
  return ALIAS_MARQUES[k] ?? [k];
}

/** Le nom relevé contient le mot-clé au début d'un mot (« Smirnoff Ice » → ice ; « Juice » → non). */
function correspond(nomRelevé: string, mots: string[]): boolean {
  const n = cleMarque(nomRelevé);
  return mots.some((m) => {
    if (!m) return false;
    const echappe = m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${echappe}`).test(n);
  });
}

export type MarqueDansPoint = {
  marque: string;
  vues: number; // visites où la marque a été relevée
  frequencePct: number; // vues / nbVisites
  dernierPrix: number | null;
  prixMoyen: number | null;
};

export type PointCible = {
  id: string;
  nom: string;
  ville: string | null;
  quartier: string | null;
  types: string;
  potentiel: string | null;
  capacite: string | null;
  telephone: string | null;
  nbVisites: number;
  derniereVisite: string; // ISO
  nbMarques: number;
  marques: MarqueDansPoint[]; // une entrée par marque cible, dans l'ordre demandé (vues = 0 si absente)
};

export type MarqueCiblee = {
  nom: string;
  nbPoints: number;
  pourcentage: number; // sur les points du périmètre
  prixMoyen: number | null;
  prixMin: number | null;
  prixMax: number | null;
  nbPrix: number;
};

export type RapportCiblage = {
  marquesCibles: string[];
  totalPoints: number; // points du périmètre (filtres appliqués)
  pointsAvecCible: number; // points où au moins une marque cible a été relevée
  parMarque: MarqueCiblee[];
  points: PointCible[];
};

export async function genererRapportCiblage(f: {
  dateFrom?: string | null;
  dateTo?: string | null;
  villeId?: string | null;
  quartier?: string | null;
  typeIds?: string[];
  typeMode?: "inclure" | "exclure";
  potentiel?: string | null; // défaut : FORT ; "TOUS" = sans filtre
  capacite?: string | null;
  marques?: string[];
}): Promise<RapportCiblage> {
  const plage = intervalleJours(f.dateFrom, f.dateTo);
  const cibles = (f.marques && f.marques.length ? f.marques : MARQUES_CIBLES_DEFAUT)
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 12);
  const motsParCible = cibles.map(motsCles);

  const typeIds = (f.typeIds ?? []).filter(Boolean);
  const correspondType = { OR: [{ typeId: { in: typeIds } }, { typesLies: { some: { typeId: { in: typeIds } } } }] };
  const sansType = {
    AND: [{ OR: [{ typeId: null }, { typeId: { notIn: typeIds } }] }, { typesLies: { none: { typeId: { in: typeIds } } } }],
  };
  const filtreType = typeIds.length === 0 ? {} : f.typeMode === "exclure" ? sansType : correspondType;

  const visites = await prisma.visite.findMany({
    where: {
      ...(plage ? { dateVisite: plage } : {}),
      pointVente: {
        estDivers: false,
        ...filtreType,
        ...(f.villeId ? { villeId: f.villeId } : {}),
        ...(f.quartier ? { quartier: { contains: f.quartier, mode: "insensitive" as const } } : {}),
      },
    },
    orderBy: { dateVisite: "desc" },
    select: {
      pointVenteId: true,
      dateVisite: true,
      potentielEstime: true,
      capaciteEstimee: true,
      pointVente: {
        select: {
          nomEtablissement: true,
          quartier: true,
          telPatron: true,
          telVendeur: true,
          ville: { select: { nom: true } },
          type: { select: { nom: true } },
          typesLies: { select: { type: { select: { nom: true } } } },
        },
      },
      marquesPresentes: {
        select: { libelleLibre: true, prix: true, marque: { select: { nom: true } } },
      },
    },
  });

  const potentielVoulu = f.potentiel === undefined || f.potentiel === null || f.potentiel === "" ? "FORT" : f.potentiel;
  const visitesParPoint = new Map<string, typeof visites>();
  for (const v of visites) {
    const l = visitesParPoint.get(v.pointVenteId) ?? [];
    l.push(v);
    visitesParPoint.set(v.pointVenteId, l);
  }

  const points: PointCible[] = [];
  let totalPoints = 0;
  const agg = cibles.map(() => ({ points: 0, prix: [] as number[] }));

  for (const [id, liste] of visitesParPoint) {
    const derniere = liste[0]; // triées de la plus récente à la plus ancienne
    if (potentielVoulu !== "TOUS" && (derniere.potentielEstime ?? "NON_EVALUE") !== potentielVoulu) continue;
    if (f.capacite && derniere.capaciteEstimee !== f.capacite) continue;
    totalPoints += 1;

    const marques: MarqueDansPoint[] = cibles.map((nom, i) => {
      let vues = 0;
      const prix: number[] = [];
      let dernierPrix: number | null = null;
      for (const v of liste) {
        let vue = false;
        for (const mp of v.marquesPresentes) {
          const nomBrut = (mp.marque?.nom ?? mp.libelleLibre ?? "").trim();
          if (!nomBrut || !correspond(nomBrut, motsParCible[i])) continue;
          vue = true;
          const p = mp.prix === null || mp.prix === undefined ? null : Number(mp.prix);
          if (p !== null && Number.isFinite(p) && p > 0) {
            prix.push(p);
            if (dernierPrix === null) dernierPrix = p; // visites déjà triées : la première rencontrée est la plus récente
          }
        }
        if (vue) vues += 1;
      }
      if (vues > 0) {
        agg[i].points += 1;
        agg[i].prix.push(...prix);
      }
      return {
        marque: nom,
        vues,
        frequencePct: Math.round((vues / liste.length) * 100),
        dernierPrix,
        prixMoyen: prix.length ? Math.round(prix.reduce((s, p) => s + p, 0) / prix.length) : null,
      };
    });

    const nbMarques = marques.filter((m) => m.vues > 0).length;
    if (nbMarques === 0) continue;
    const pv = derniere.pointVente;
    const noms = new Set<string>();
    if (pv.type?.nom) noms.add(pv.type.nom);
    for (const t of pv.typesLies) noms.add(t.type.nom);
    points.push({
      id,
      nom: pv.nomEtablissement,
      ville: pv.ville?.nom ?? null,
      quartier: pv.quartier ?? null,
      types: [...noms].join(", "),
      potentiel: derniere.potentielEstime ?? null,
      capacite: derniere.capaciteEstimee ?? null,
      telephone: pv.telPatron || pv.telVendeur || null,
      nbVisites: liste.length,
      derniereVisite: derniere.dateVisite.toISOString(),
      nbMarques,
      marques,
    });
  }

  points.sort((a, b) => {
    const fa = a.marques.reduce((s, m) => s + m.frequencePct, 0);
    const fb = b.marques.reduce((s, m) => s + m.frequencePct, 0);
    return b.nbMarques - a.nbMarques || fb - fa || a.nom.localeCompare(b.nom, "fr");
  });

  const parMarque: MarqueCiblee[] = cibles.map((nom, i) => {
    const p = agg[i].prix;
    return {
      nom,
      nbPoints: agg[i].points,
      pourcentage: totalPoints ? arrondi((agg[i].points / totalPoints) * 100) : 0,
      prixMoyen: p.length ? Math.round(p.reduce((s, x) => s + x, 0) / p.length) : null,
      prixMin: p.length ? Math.min(...p) : null,
      prixMax: p.length ? Math.max(...p) : null,
      nbPrix: p.length,
    };
  });

  return { marquesCibles: cibles, totalPoints, pointsAvecCible: points.length, parMarque, points };
}
