/**
 * Quantités en cartons, à la bouteille près :
 *   1 carton = 24 bouteilles · ½ carton = 12 bouteilles · ¼ de carton = 6 bouteilles (un pack) · 1 bouteille = 1/24.
 * Une bouteille se facture le 24e du prix d'un carton (30 000 FCFA le carton → 1 250 FCFA la bouteille).
 */
export const BOUTEILLES_PAR_CARTON = 24;
export const PAS_CARTON = 0.25;
export const PAS_BOUTEILLE = 1 / BOUTEILLES_PAR_CARTON;

/** Vrai si `q` est une quantité de cartons valide : positive, en bouteilles entières, et raisonnable. */
export function quantiteCartonValide(q: unknown, max = 100000): q is number {
  return typeof q === "number" && Number.isFinite(q) && q > 0 && q <= max && Math.abs(q * BOUTEILLES_PAR_CARTON - Math.round(q * BOUTEILLES_PAR_CARTON)) < 1e-6;
}

/** Ramène une saisie à la bouteille entière la plus proche (jamais négative). */
export function arrondirBouteille(q: number): number {
  if (!Number.isFinite(q) || q <= 0) return 0;
  return Math.round(q * BOUTEILLES_PAR_CARTON) / BOUTEILLES_PAR_CARTON;
}
/** Anciens noms, conservés pour les imports existants. */
export const arrondirQuart = arrondirBouteille;
/** Ancien nom, conservé pour les imports existants. */
export const arrondirDemi = arrondirQuart;

/** « 1,5 » / « 0,25 » / « 2 » : virgule décimale, pas de zéro inutile (2 décimales pour les bouteilles isolées). */
export function formaterCartons(q: number): string {
  const v = arrondirBouteille(Math.abs(q)) * (q < 0 ? -1 : 1);
  return String(Math.round(v * 100) / 100).replace(".", ",");
}

/** Nombre de bouteilles pour une quantité de cartons (24 par carton). */
export function enBouteilles(q: number): number {
  return Math.round(q * BOUTEILLES_PAR_CARTON);
}

/** « 6 bouteilles » / « 1 bouteille » / « 30 bouteilles ». */
export function formaterBouteilles(q: number): string {
  const n = enBouteilles(q);
  return `${n} bouteille${n > 1 ? "s" : ""}`;
}

/** Bouteilles → cartons (24 par carton), sans arrondi : « 7 bouteilles » = 7/24 de carton. */
export function cartonsDepuisBouteilles(b: number): number {
  return b / BOUTEILLES_PAR_CARTON;
}

/**
 * Stock lisible à la bouteille près : « 12 cartons 6 bouteilles », « 1 carton », « 5 bouteilles ».
 * (formaterCartons arrondit au quart de carton : il masquerait les bouteilles isolées.)
 */
export function formaterStock(q: number): string {
  const total = enBouteilles(Math.abs(q));
  const signe = q < 0 && total > 0 ? "-" : "";
  const c = Math.floor(total / BOUTEILLES_PAR_CARTON);
  const b = total % BOUTEILLES_PAR_CARTON;
  const parts: string[] = [];
  if (c > 0) parts.push(`${c} carton${c > 1 ? "s" : ""}`);
  if (b > 0) parts.push(`${b} bouteille${b > 1 ? "s" : ""}`);
  return signe + (parts.length ? parts.join(" ") : "0 carton");
}

/** Découpe une quantité de cartons en cartons entiers + packs de 6 bouteilles (0 à 3) + bouteilles seules (0 à 5). */
export function decomposerCartons(q: number): { cartons: number; packs: number; bouteilles: number } {
  const total = Math.round(Math.max(0, q) * BOUTEILLES_PAR_CARTON); // en bouteilles
  const reste = total % BOUTEILLES_PAR_CARTON;
  return { cartons: Math.floor(total / BOUTEILLES_PAR_CARTON), packs: Math.floor(reste / 6), bouteilles: reste % 6 };
}

/** Sans fraction : « 1 carton + 1 pack de 6 + 2 bouteilles », « 3 packs de 6 », « 2 cartons ». */
export function formaterPacks(q: number): string {
  const { cartons, packs, bouteilles } = decomposerCartons(q);
  const parts: string[] = [];
  if (cartons > 0) parts.push(`${cartons} carton${cartons > 1 ? "s" : ""}`);
  if (packs > 0) parts.push(`${packs} pack${packs > 1 ? "s" : ""} de 6`);
  if (bouteilles > 0) parts.push(`${bouteilles} bouteille${bouteilles > 1 ? "s" : ""}`);
  return parts.length ? parts.join(" + ") : "0";
}

/**
 * Quantité d'une ligne de document (facture, bon de livraison, liste) : « 2 », « 1,25 » pour les cartons
 * et quarts de carton comme avant, « 1 carton 5 btl » dès qu'il y a des bouteilles isolées.
 */
export function formaterQuantiteLigne(q: number): string {
  const total = Math.round(Math.abs(q) * BOUTEILLES_PAR_CARTON);
  if (total % 6 === 0) return formaterCartons(q);
  const c = Math.floor(total / BOUTEILLES_PAR_CARTON);
  const b = total % BOUTEILLES_PAR_CARTON;
  return c > 0 ? `${c} carton${c > 1 ? "s" : ""} ${b} btl` : `${b} btl`;
}
