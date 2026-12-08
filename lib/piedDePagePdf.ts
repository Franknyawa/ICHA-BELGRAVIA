import type jsPDF from "jspdf";
import { SOCIETE } from "./marque";

/** Hauteur réservée en bas de chaque page pour le pied de page légal (mm). */
export const HAUTEUR_PIED_DE_PAGE = 24;

/**
 * Pied de page légal centré (ETS. SIRI IMPORT : adresse, NC / RC, téléphone, e-mail) sur CHAQUE page du document.
 * À appeler une fois le document terminé, juste avant l'enregistrement.
 */
export function ajouterPiedDePage(doc: jsPDF) {
  const L = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const pages = doc.getNumberOfPages();
  const pas = 3.7;
  const y0 = H - 6 - pas * 3;

  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setTextColor(120, 120, 120);
    doc.setFontSize(8);

    // Ligne 1 : nom en gras, puis l'adresse.
    const nom = SOCIETE.nom;
    const reste = ` :- ${SOCIETE.adresse}`;
    doc.setFont("times", "bold");
    const wNom = doc.getTextWidth(nom);
    doc.setFont("times", "normal");
    const wReste = doc.getTextWidth(reste);
    const x = (L - (wNom + wReste)) / 2;
    doc.setFont("times", "bold");
    doc.text(nom, x, y0);
    doc.setFont("times", "normal");
    doc.text(reste, x + wNom, y0);

    doc.text(`NC : ${SOCIETE.nc}, RC : ${SOCIETE.rc}`, L / 2, y0 + pas, { align: "center" });
    doc.text(`TEL : ${SOCIETE.tel}`, L / 2, y0 + pas * 2, { align: "center" });
    doc.text(`Email : ${SOCIETE.email}`, L / 2, y0 + pas * 3, { align: "center" });
  }
}
