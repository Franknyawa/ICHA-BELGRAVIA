/**
 * Quantités en cartons, par quart de carton :
 *   1 carton = 24 bouteilles · ½ carton = 12 bouteilles · ¼ de carton = 6 bouteilles (un pack).
 * Un quart de carton se facture le quart du prix d'un carton.
 */
export const BOUTEILLES_PAR_CARTON = 24;
export const PAS_CARTON = 0.25;

/** Vrai si `q` est une quantité de cartons valide : positive, multiple de 0,25, et raisonnable. */
export function quantiteCartonValide(q: unknown, max = 100000): q is number {
  return typeof q === "number" && Number.isFinite(q) && q > 0 && q <= max && Number.isInteger(q * 4);
}

/** Ramène une saisie au quart de carton le plus proche (jamais négative). */
export function arrondirQuart(q: number): number {
  if (!Number.isFinite(q) || q <= 0) return 0;
  return Math.round(q * 4) / 4;
}
/** Ancien nom, conservé pour les imports existants. */
export const arrondirDemi = arrondirQuart;

/** « 1,5 » / « 0,25 » / « 2 » : virgule décimale, pas de zéro inutile. */
export function formaterCartons(q: number): string {
  return String(arrondirQuart(Math.abs(q)) * (q < 0 ? -1 : 1)).replace(".", ",");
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

/** Découpe une quantité de cartons en cartons entiers + packs de 6 bouteilles (0 à 3). */
export function decomposerCartons(q: number): { cartons: number; packs: number } {
  const total = Math.round(Math.max(0, q) * 4); // en packs de 6
  return { cartons: Math.floor(total / 4), packs: total % 4 };
}

/** Sans fraction : « 1 carton + 1 pack de 6 », « 3 packs de 6 », « 2 cartons ». */
export function formaterPacks(q: number): string {
  const { cartons, packs } = decomposerCartons(q);
  const parts: string[] = [];
  if (cartons > 0) parts.push(`${cartons} carton${cartons > 1 ? "s" : ""}`);
  if (packs > 0) parts.push(`${packs} pack${packs > 1 ? "s" : ""} de 6`);
  return parts.length ? parts.join(" + ") : "0";
}
