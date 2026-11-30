"use client";

import { formaterMontant } from "./facturePdf";
import type { Colonne } from "./rapports";
import { NOM_APP, SIGNATURE_APP } from "./marque";
import { ajouterLogoPdf } from "./logoPdf";

const COULEUR_EMERAUDE: [number, number, number] = [15, 61, 46];
const COULEUR_OR: [number, number, number] = [166, 124, 35];
const COULEUR_IVOIRE: [number, number, number] = [250, 247, 238];
const COULEUR_ENCRE: [number, number, number] = [26, 46, 34];
const COULEUR_TEXTE_ATT: [number, number, number] = [90, 100, 92];

export type ExportRapportData = {
  titre: string;
  sousTitre: string; // résumé des filtres actifs, affiché sous le titre
  colonnes: Colonne[];
  lignes: Record<string, string | number>[];
  totaux: Record<string, number>;
};

/**
 * Export PDF générique pour n'importe quelle vue de rapport (par
 * commercial / point de vente / ville / quartier / détail des ventes) —
 * une seule fonction suffit puisque colonnes/lignes/totaux décrivent
 * entièrement la table à dessiner. Même identité visuelle que les
 * factures/bons de livraison (émeraude/or/ivoire).
 */
export async function exporterRapportPdf(data: ExportRapportData) {
  const { default: jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF({ orientation: data.colonnes.length > 6 ? "landscape" : "portrait" });
  const largeur = doc.internal.pageSize.getWidth();

  doc.setFillColor(...COULEUR_EMERAUDE);
  doc.rect(0, 0, largeur, 26, "F");
  doc.setTextColor(...COULEUR_IVOIRE);
  const largeurLogo = await ajouterLogoPdf(doc, 14, 3, 20);
  const xTexte = largeurLogo ? 14 + largeurLogo + 6 : 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(NOM_APP, xTexte, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`${data.titre} — ${SIGNATURE_APP}`, xTexte, 19);

  doc.setTextColor(...COULEUR_TEXTE_ATT);
  doc.setFontSize(9);
  doc.text(data.sousTitre || "Toutes périodes, tous filtres", 14, 33);
  if (data.colonnes.length > 10) doc.text("Montants en FCFA", largeur / 2, 33, { align: "center" });
  doc.text(`Généré le ${new Date().toLocaleDateString("fr-FR")}`, largeur - 14, 33, { align: "right" });

  const formatCell = (colonne: Colonne, valeur: string | number) => {
    if (valeur === null || valeur === undefined || valeur === "" || valeur === "—") return "—";
    if (colonne.montant) return data.colonnes.length > 10 ? formaterMontant(Number(valeur)) : `${formaterMontant(Number(valeur))} FCFA`;
    if (colonne.pourcentage) return `${Number(valeur).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
    if (colonne.cle === "cartons" && typeof valeur === "number") return String(valeur).replace(".", ",");
    return String(valeur ?? "—") || "—";
  };

  autoTable(doc, {
    startY: 39,
    head: [data.colonnes.map((c) => c.label)],
    // Une ligne portant "__groupe" est un titre de section (regroupement) qui
    // occupe toute la largeur du tableau.
    body: data.lignes.map((ligne) =>
      typeof ligne.__groupe === "string"
        ? [
            {
              content: ligne.__groupe,
              colSpan: data.colonnes.length,
              styles: { fontStyle: "bold" as const, fillColor: [240, 234, 218] as [number, number, number], textColor: COULEUR_ENCRE },
            },
          ]
        : data.colonnes.map((c) => formatCell(c, ligne[c.cle]))
    ),
    foot: Object.keys(data.totaux).length === 0 ? undefined : [
      data.colonnes.map((c, i) => {
        if (i === 0) return "Total";
        if (c.cle in data.totaux) return formatCell(c, data.totaux[c.cle]);
        return "";
      }),
    ],
    styles: { fontSize: data.colonnes.length > 10 ? 6 : 8.5, cellPadding: data.colonnes.length > 10 ? 1.4 : undefined, textColor: COULEUR_ENCRE },
    headStyles: { fillColor: COULEUR_EMERAUDE, textColor: COULEUR_IVOIRE, fontStyle: "bold" },
    footStyles: { fillColor: [240, 234, 218], textColor: COULEUR_ENCRE, fontStyle: "bold" },
    columnStyles: Object.fromEntries(
      data.colonnes.map((c, i) => [i, c.droite ? { halign: "right" as const } : {}])
    ),
    alternateRowStyles: { fillColor: [252, 250, 245] },
  });

  doc.save(`rapport-${data.titre.toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
