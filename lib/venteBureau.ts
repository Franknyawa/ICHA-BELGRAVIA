import type { Prisma, PrismaClient } from "@prisma/client";

/** Valeur réservée du choix « Vente au bureau » dans « Commercial concerné » (aucun commercial terrain). */
export const ID_VENTE_BUREAU = "VENTE_BUREAU";

const IDENTIFIANT = "vente-bureau";

/**
 * Compte technique qui porte les ventes faites au bureau : inactif (il ne se connecte jamais, n'apparaît ni dans les
 * objectifs ni dans les performances ni dans le classement des commerciaux), mais ses ventes ressortent comme
 * une ligne « Vente au bureau » dans les rapports. Créé à la première utilisation.
 */
export async function utilisateurVenteBureau(db: PrismaClient | Prisma.TransactionClient): Promise<string> {
  const u = await db.user.upsert({
    where: { identifiant: IDENTIFIANT },
    update: {},
    create: { identifiant: IDENTIFIANT, passwordHash: "!compte-technique", role: "COMMERCIAL", nom: "au bureau", prenom: "Vente", actif: false },
    select: { id: true },
  });
  return u.id;
}
