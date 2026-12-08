import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { aAcces, aEcriture } from "@/lib/permissions";
import { emettreDocumentCorrectif, RefusDocument } from "@/lib/documentsCorrectifs";
import { calculerCommande, calculerPaiement, montantLigne, type ModePaiementValue } from "@/lib/pricing";
import { quantiteCartonValide, arrondirBouteille } from "@/lib/quantites";

export const dynamic = "force-dynamic";

/**
 * Actions de l'admin sur UNE commande (ADMIN et SUPER_ADMIN seulement pour
 * toute écriture ; le superviseur peut seulement lire) :
 *  - GET    : commande + catalogue de sa gamme + barème, pour la fenêtre de modification.
 *  - PATCH  : { action: "MODIFIER" | "MODE" | "REACTIVER" }
 *  - DELETE : annulation d'une commande (remet le stock, annule ses encaissements, la supprime ou la solde par une FR).
 *
 * Règle commune : dès qu'un encaissement existe en caisse pour la commande, on
 * ne modifie plus son montant ni son statut — il faut d'abord annuler
 * l'encaissement dans la caisse. Le journal de caisse ne ment donc jamais.
 */

const MODES = ["ESPECES", "MOBILE_MONEY", "CREDIT_PARTIEL", "CREDIT_TOTAL"] as const;

class Refus extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const SELECT = {
  id: true,
  statut: true,
  gammeId: true,
  montantTotal: true,
  montantRecu: true,
  modePaiement: true,
  operateurMobile: true,
  mobileMoneyConfirme: true,
  prixNegocie: true,
  lignes: { select: { produitId: true, quantite: true, prixUnitaire: true } },
} as const;

function transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Une facture retour / d'avoir émise est définitive : la commande ne peut plus être modifiée, réactivée ni supprimée. */
async function verifierSansDocumentCorrectif(tx: Prisma.TransactionClient, commandeId: string) {
  const n = await tx.documentCorrectif.count({ where: { commandeId } });
  if (n > 0) {
    throw new Refus(409, "Une facture retour ou d'avoir a été émise pour cette commande : elle ne peut plus être modifiée.");
  }
}

async function aDesEncaissements(tx: Prisma.TransactionClient, commandeId: string) {
  const n = await tx.operationCaisse.count({
    where: { commandeId, categorie: { in: ["ENCAISSEMENT_COMMANDE", "ENCAISSEMENT_CREDIT"] } },
  });
  return n > 0;
}

function reponseErreur(e: unknown) {
  if (e instanceof Refus) return NextResponse.json({ error: e.message }, { status: e.status });
  if ((e as { code?: string })?.code === "P2034") {
    return NextResponse.json({ error: "Cette commande vient d'être modifiée. Rafraîchissez la page." }, { status: 409 });
  }
  throw e;
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!aAcces(session, "commandes")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });

  const c = await prisma.commande.findUnique({
    where: { id: params.id },
    select: {
      ...SELECT,
      observations: true,
      dateLivraison: true,
      lignes: { select: { produitId: true, quantite: true, produit: { select: { nom: true } } } },
    },
  });
  if (!c) return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });

  const [produits, paliers, encaissements] = await Promise.all([
    prisma.produit.findMany({ where: { actif: true, gammeId: c.gammeId }, orderBy: { ordre: "asc" }, select: { id: true, nom: true } }),
    prisma.palierPrixCarton.findMany({
      where: { actif: true, gammeId: c.gammeId },
      orderBy: { cartonsMin: "asc" },
      select: { cartonsMin: true, cartonsMax: true, prixCarton: true },
    }),
    prisma.operationCaisse.count({
      where: { commandeId: c.id, categorie: { in: ["ENCAISSEMENT_COMMANDE", "ENCAISSEMENT_CREDIT"] } },
    }),
  ]);
  return NextResponse.json({
    commande: c,
    produits,
    paliers: paliers.map((p) => ({ cartonsMin: p.cartonsMin, cartonsMax: p.cartonsMax, prixCarton: Number(p.prixCarton) })),
    verrouille: encaissements > 0,
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!aEcriture(session, "commandes")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });

  const b = await req.json().catch(() => ({}));

  try {
    // --- Changer seulement le mode de paiement déclaré (espèces / Orange / MTN) ----------
    if (b.action === "MODE") {
      const choix = b.modePaiement as string;
      if (!["ESPECES", "ORANGE_MONEY", "MTN_MOMO"].includes(choix)) {
        return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
      }
      await transaction(async (tx) => {
        const c = await tx.commande.findUnique({ where: { id: params.id }, select: SELECT });
        if (!c) throw new Refus(404, "Commande introuvable.");
        if (c.modePaiement === "CREDIT_PARTIEL" || c.modePaiement === "CREDIT_TOTAL") {
          throw new Refus(409, "Une commande à crédit se modifie par « Modifier la commande ».");
        }
        const mobile = choix !== "ESPECES";
        const mode: ModePaiementValue = mobile ? "MOBILE_MONEY" : "ESPECES";
        const p = calculerPaiement(mode, Number(c.montantTotal), 0, mobile ? c.mobileMoneyConfirme : false);
        await tx.commande.update({
          where: { id: c.id },
          data: { modePaiement: mode, operateurMobile: mobile ? choix : null, ...p },
        });
      });
      return NextResponse.json({ ok: true });
    }

    // --- Réactiver : la commande revient « à traiter », comme si le commercial venait de la saisir ---------------
    if (b.action === "REACTIVER") {
      await transaction(async (tx) => {
        const c = await tx.commande.findUnique({ where: { id: params.id }, select: SELECT });
        if (!c) throw new Refus(404, "Commande introuvable.");
        await verifierSansDocumentCorrectif(tx, c.id);
        if (c.statut !== "LIVREE" && c.statut !== "EN_COURS_LIVRAISON") {
          throw new Refus(409, "Seule une commande validée ou livrée peut être réactivée.");
        }
        if (await aDesEncaissements(tx, c.id)) {
          throw new Refus(409, "Des encaissements existent en caisse pour cette commande : annulez-les d'abord dans la Caisse.");
        }
        await tx.commande.update({ where: { id: c.id }, data: { statut: "NON_TRAITEE", livreeLe: null, dateLivraison: null } });
      });
      return NextResponse.json({ ok: true });
    }

    // --- Modifier la commande : lignes, paiement, note, date prévue ---------------------------
    if (b.action === "MODIFIER") {
      const brutes = Array.isArray(b.lignes) ? b.lignes : [];
      const quantites = new Map<string, number>();
      for (const l of brutes) {
        const q = Number(l?.quantite);
        if (typeof l?.produitId !== "string" || !quantiteCartonValide(q)) {
          return NextResponse.json({ error: "Lignes invalides : produit et quantité positive (à la bouteille) requis." }, { status: 400 });
        }
        quantites.set(l.produitId, (quantites.get(l.produitId) || 0) + q);
      }
      if (quantites.size === 0) return NextResponse.json({ error: "Une commande doit contenir au moins un produit." }, { status: 400 });

      await transaction(async (tx) => {
        const c = await tx.commande.findUnique({ where: { id: params.id }, select: SELECT });
        if (!c) throw new Refus(404, "Commande introuvable.");
        await verifierSansDocumentCorrectif(tx, c.id);
        if (await aDesEncaissements(tx, c.id)) {
          throw new Refus(409, "Des encaissements existent en caisse pour cette commande : annulez-les d'abord dans la Caisse.");
        }

        const ids = [...quantites.keys()];
        const produits = await tx.produit.findMany({ where: { id: { in: ids }, actif: true }, select: { id: true, gammeId: true } });
        if (produits.length !== ids.length) throw new Refus(400, "Un ou plusieurs produits ne sont plus disponibles.");
        if (c.gammeId && produits.some((p) => p.gammeId !== c.gammeId)) {
          throw new Refus(400, "Tous les produits doivent appartenir à la gamme de la commande.");
        }

        const paliers = await tx.palierPrixCarton.findMany({ where: { actif: true, gammeId: c.gammeId }, orderBy: { cartonsMin: "asc" } });
        // (le barème n'est requis que sans prix négocié — vérifié plus bas)
        // Prix négocié : conservé tel quel à la modification (ou changé / retiré explicitement).
        let prixNegocie = c.prixNegocie && c.lignes[0] ? Math.round(Number(c.lignes[0].prixUnitaire)) : 0;
        if (typeof b.prixCartonNegocie === "number" && Number.isFinite(b.prixCartonNegocie)) {
          if (b.prixCartonNegocie < 0 || b.prixCartonNegocie > 10_000_000) throw new Refus(400, "Prix négocié invalide.");
          prixNegocie = Math.round(b.prixCartonNegocie);
        }
        if (paliers.length === 0 && prixNegocie <= 0) throw new Refus(500, "Aucun barème de prix pour cette gamme.");
        const { prixCarton, montantTotal } = calculerCommande(
          ids.map((id) => ({ quantite: quantites.get(id)! })),
          paliers.map((p) => ({ cartonsMin: p.cartonsMin, cartonsMax: p.cartonsMax, prixCarton: Number(p.prixCarton) })),
          prixNegocie
        );

        // Paiement : le mode choisi décide, jamais un montant libre (sauf crédit partiel).
        const mode = (MODES as readonly string[]).includes(b.modePaiement) ? (b.modePaiement as ModePaiementValue) : (c.modePaiement as ModePaiementValue);
        let operateur: string | null = null;
        if (mode === "MOBILE_MONEY") {
          operateur = ["ORANGE_MONEY", "MTN_MOMO"].includes(b.operateurMobile) ? b.operateurMobile : c.operateurMobile;
          if (!operateur) throw new Refus(400, "Choisissez l'opérateur Mobile Money : Orange Money ou MTN MoMo.");
        }
        const paiement = calculerPaiement(mode, montantTotal, Number(b.montantRecu) || Number(c.montantRecu), c.mobileMoneyConfirme);

        // Stock : on ne touche que la différence, mouvement journalisé.
        const avant = new Map<string, number>();
        for (const l of c.lignes) if (l.produitId) avant.set(l.produitId, (avant.get(l.produitId) || 0) + l.quantite);
        for (const pid of new Set([...avant.keys(), ...quantites.keys()])) {
          const brut = (quantites.get(pid) || 0) - (avant.get(pid) || 0); // > 0 : on sort plus de cartons
          const delta = Math.sign(brut) * arrondirBouteille(Math.abs(brut)); // à la bouteille près, sans dérive
          if (delta === 0) continue;
          await tx.stock.upsert({
            where: { produitId: pid },
            update: { quantiteCartons: { decrement: delta } },
            create: { produitId: pid, quantiteCartons: -delta, seuilAlerte: 20 },
          });
          await tx.$executeRaw`UPDATE stock SET quantite_cartons = ROUND(quantite_cartons * 24) / 24 WHERE produit_id = ${pid}`;
          await tx.mouvementStock.create({
            data: {
              produitId: pid,
              type: delta > 0 ? "SORTIE" : "ENTREE",
              quantiteCartons: Math.abs(delta),
              referenceType: "COMMANDE",
              referenceId: c.id,
              note: "Modification de commande",
            },
          });
        }

        await tx.ligneCommande.deleteMany({ where: { commandeId: c.id } });
        await tx.ligneCommande.createMany({
          data: ids.map((id) => ({
            commandeId: c.id,
            produitId: id,
            quantite: quantites.get(id)!,
            prixUnitaire: prixCarton,
            sousTotal: montantLigne(quantites.get(id)!, prixCarton),
          })),
        });

        const date = typeof b.dateLivraison === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dateLivraison) ? new Date(`${b.dateLivraison}T00:00:00+01:00`) : undefined;
        await tx.commande.update({
          where: { id: c.id },
          data: {
            montantTotal,
            prixNegocie: prixNegocie > 0,
            modePaiement: mode,
            operateurMobile: operateur,
            ...paiement,
            ...(typeof b.observations === "string" ? { observations: b.observations.trim().slice(0, 500) || null } : {}),
            ...(date ? { dateLivraison: date } : b.dateLivraison === "" ? { dateLivraison: null } : {}),
          },
        });
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (e) {
    return reponseErreur(e);
  }
}

/**
 * Annule une commande enregistrée (à traiter, validée ou livrée) pour pouvoir la refaire :
 *  - ses encaissements en caisse sont annulés automatiquement (la commande sort des encaissements) ;
 *  - les cartons (et échantillons) retournent en stock ;
 *  - jamais facturée : la commande disparaît. Déjà facturée : elle est annulée par une facture retour totale (FR),
 *    on ne supprime jamais une facture numérotée.
 * Une commande soldée par FR est archivée d'office : elle disparaît des commandes en cours.
 * La réponse contient de quoi pré-remplir une nouvelle saisie (`refaire`).
 */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!aEcriture(session, "commandes")) return NextResponse.json({ error: "Non autorisé." }, { status: 403 });

  try {
    const resultat = await transaction(async (tx) => {
      const c = await tx.commande.findUnique({
        where: { id: params.id },
        select: {
          ...SELECT,
          numeroFV: true,
          pointVenteId: true,
          commercialId: true,
          dateCommande: true,
          dateLivraison: true,
          observations: true,
          gammeId: true,
          commercial: { select: { identifiant: true } },
          pointVente: { select: { id: true, nomEtablissement: true, nomVendeur: true, telVendeur: true, quartier: true, estDivers: true, ville: { select: { nom: true } } } },
          lignes: { select: { id: true, produitId: true, quantite: true, prixUnitaire: true } },
        },
      });
      if (!c) throw new Refus(404, "Commande introuvable.");

      // Un remboursement client déjà versé est lié à une facture d'avoir / retour : on ne l'annule pas ici.
      const rembourse = await tx.operationCaisse.count({ where: { commandeId: c.id, categorie: "REMBOURSEMENT_CLIENT" } });
      if (rembourse > 0) throw new Refus(409, "Un remboursement client a déjà été fait pour cette commande : elle ne peut plus être annulée.");

      // Encaissements de la commande : annulés d'office (la commande sort de la caisse).
      const encaissements = await tx.operationCaisse.findMany({
        where: { commandeId: c.id, categorie: { in: ["ENCAISSEMENT_COMMANDE", "ENCAISSEMENT_CREDIT"] } },
        select: { id: true, categorie: true, montant: true },
      });
      const encaisseCredit = encaissements.filter((o) => o.categorie === "ENCAISSEMENT_CREDIT").reduce((t, o) => t + Number(o.montant), 0);
      if (encaissements.length > 0) {
        await tx.operationCaisse.deleteMany({ where: { id: { in: encaissements.map((o) => o.id) } } });
      }

      // Échantillons sortis du stock avec la commande : ils y retournent aussi.
      const echantillons = await tx.mouvementStock.findMany({
        where: { referenceType: "ECHANTILLON", referenceId: c.id },
        select: { id: true, produitId: true, quantiteCartons: true },
      });
      const rendreAuStock = async (produitId: string, quantite: number, note: string) => {
        await tx.stock.upsert({
          where: { produitId },
          update: { quantiteCartons: { increment: quantite } },
          create: { produitId, quantiteCartons: quantite, seuilAlerte: 20 },
        });
        await tx.$executeRaw`UPDATE stock SET quantite_cartons = ROUND(quantite_cartons * 24) / 24 WHERE produit_id = ${produitId}`;
        await tx.mouvementStock.create({ data: { produitId, type: "ENTREE", quantiteCartons: quantite, referenceType: "COMMANDE", referenceId: c.id, note } });
      };
      for (const m of echantillons) await rendreAuStock(m.produitId, m.quantiteCartons, "Annulation de commande — échantillons");

      const refaire = {
        pointVente: c.pointVente.estDivers ? null : { id: c.pointVente.id, nomEtablissement: c.pointVente.nomEtablissement, nomVendeur: c.pointVente.nomVendeur, telVendeur: c.pointVente.telVendeur, quartier: c.pointVente.quartier, ville: c.pointVente.ville?.nom ?? null },
        divers: c.pointVente.estDivers,
        commercialId: c.commercial.identifiant === "vente-bureau" ? "VENTE_BUREAU" : c.commercialId,
        gammeId: c.gammeId,
        lignes: c.lignes.filter((l) => l.produitId).map((l) => ({ produitId: l.produitId as string, quantite: l.quantite })),
        prixNegocie: c.prixNegocie ? Number(c.lignes[0]?.prixUnitaire ?? 0) : 0,
        modePaiement: c.modePaiement,
        operateurMobile: c.operateurMobile,
        dateCommande: c.dateCommande.toISOString().slice(0, 10),
        dateLivraison: c.dateLivraison ? c.dateLivraison.toISOString().slice(0, 10) : "",
        observations: c.observations ?? "",
      };

      // Facture de vente déjà émise : on ne supprime jamais une facture numérotée. L'annulation se fait par une
      // facture retour totale (FR) : le stock est remis, la créance tombe à zéro, la piste d'audit reste intacte.
      if (c.numeroFV) {
        const deja = await tx.documentCorrectifLigne.groupBy({ by: ["ligneCommandeId"], where: { document: { commandeId: c.id } }, _sum: { quantite: true } });
        const dejaParLigne = new Map(deja.map((r) => [r.ligneCommandeId, Number(r._sum.quantite || 0)]));
        const restantes = c.lignes
          .map((l) => ({ ligneId: l.id, quantite: l.quantite - (dejaParLigne.get(l.id) || 0) }))
          .filter((l) => l.quantite > 1e-9);
        if (restantes.length === 0) throw new Refus(409, "Cette facture est déjà entièrement couverte par des factures retour / d'avoir.");
        if (encaisseCredit > 0) await tx.commande.update({ where: { id: c.id }, data: { montantRecu: { decrement: encaisseCredit } } });
        try {
          const doc = await emettreDocumentCorrectif(tx, {
            type: "FR",
            commandeId: c.id,
            lignes: restantes,
            motif: "Annulation de commande",
            destination: "STOCK",
            creeParId: session!.userId,
          });
          // Commande annulée : elle quitte les commandes en cours (elle reste consultable dans les Archives).
          await tx.commande.update({ where: { id: c.id }, data: { archiveeLe: new Date() } });
          return { numero: doc.numero, refaire, encaissementsAnnules: encaissements.length };
        } catch (e) {
          if (e instanceof RefusDocument) throw new Refus(e.status, e.message);
          throw e;
        }
      }

      // Jamais facturée : les cartons retournent en stock et la commande est supprimée.
      await verifierSansDocumentCorrectif(tx, c.id);
      for (const l of c.lignes) {
        if (!l.produitId) continue;
        await rendreAuStock(l.produitId, l.quantite, "Annulation de commande");
      }
      await tx.notification.deleteMany({ where: { commandeId: c.id } });
      await tx.commande.delete({ where: { id: c.id } }); // les lignes partent en cascade
      return { numero: null as string | null, refaire, encaissementsAnnules: encaissements.length };
    });
    return NextResponse.json({ ok: true, ...resultat });
  } catch (e) {
    return reponseErreur(e);
  }
}
