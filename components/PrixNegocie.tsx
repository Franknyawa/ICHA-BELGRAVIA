"use client";

import { IconBox } from "@/components/icons";
import { nombreFr } from "@/lib/format";

/**
 * Prix négocié avec le client — à renseigner AVANT les quantités. Vide : tarif général (barème par palier).
 * Renseigné : ce prix s'applique à toutes les bouteilles de la commande, quel que soit le volume.
 * Le commercial le saisit au carton (24 bouteilles), au pack (6 bouteilles) ou à la bouteille ; en interne,
 * `prix` reste TOUJOURS le prix du carton (1 pack = ¼ de carton, donc prix du pack × 4 ; 1 bouteille = 1/24,
 * donc prix de la bouteille × 24). Sans prix négocié, la bouteille vaut le 24e du prix du carton du barème.
 * « Enregistrer pour ce client » le mémorise : il sera proposé d'office à ses prochaines commandes.
 */
export type Unite = "CARTON" | "PACK" | "BOUTEILLE";
/** Nombre d'unités de chaque sorte dans un carton. */
const PAR_CARTON: Record<Unite, number> = { CARTON: 1, PACK: 4, BOUTEILLE: 24 };
export type EtatPrix = { prix: string; memoriser: boolean; unite: Unite };
export const PRIX_VIDE: EtatPrix = { prix: "", memoriser: false, unite: "CARTON" };

const lire = (v: string) => Math.round(Number(v.replace(/\s/g, "").replace(",", ".")) || 0);

/** Corps à joindre à la commande selon la saisie (`memo` = prix déjà enregistré sur la fiche du client). */
export function champsPrix(etat: EtatPrix, memo: number | null, estDivers: boolean) {
  const prix = lire(etat.prix);
  if (prix > 0) return { prixCartonNegocie: prix, ...(etat.memoriser && !estDivers ? { memoriserPrix: true } : {}) };
  // Champ vidé alors qu'un prix était enregistré : tarif général (et on oublie le prix enregistré si demandé).
  if (memo) return { prixCartonNegocie: 0, ...(etat.memoriser ? { memoriserPrix: true } : {}) };
  return {};
}

/** « 5 375 » ou « 5 362,5 » : le prix du pack déduit du prix du carton. */
const prixPack = (carton: number) => nombreFr(Math.round((carton / 4) * 100) / 100);
/** « 1 250 » ou « 1 345,83 » : le prix d'une bouteille déduit du prix du carton. */
export const prixBouteille = (carton: number) => nombreFr(Math.round((carton / 24) * 100) / 100);

export default function PrixNegocie({
  etat,
  onChange,
  memo,
  prixBase,
  estDivers,
  gamme,
}: {
  etat: EtatPrix;
  onChange: (e: EtatPrix) => void;
  memo: number | null;
  prixBase: number;
  estDivers: boolean;
  gamme: string;
}) {
  const prix = lire(etat.prix);
  const modifie = prix > 0 && prix !== memo;
  const pack = etat.unite === "PACK";
  const bouteille = etat.unite === "BOUTEILLE";
  const parCarton = PAR_CARTON[etat.unite];
  // Ce que le commercial voit dans le champ : le prix du carton, du pack (÷ 4) ou de la bouteille (÷ 24).
  const affiche = !etat.prix ? "" : parCarton === 1 ? etat.prix : String(Math.round((prix / parCarton) * 100) / 100).replace(".", ",");

  const saisir = (texte: string) => {
    const chiffres = texte.replace(/[^\d\s]/g, "");
    onChange({ ...etat, prix: chiffres.trim() ? String(Math.round(lire(chiffres) * parCarton)) : "" });
  };

  const choix: { id: Unite; titre: string; detail: string }[] = [
    { id: "CARTON", titre: "Prix du carton", detail: "24 bouteilles" },
    { id: "PACK", titre: "Prix du pack", detail: "6 bouteilles" },
    { id: "BOUTEILLE", titre: "Prix de la bouteille", detail: "à l'unité" },
  ];

  return (
    <div className="rounded-lg border border-line bg-bg-elevated p-3.5">
      <p className="text-sm font-extrabold text-ink">Prix négocié avec ce client <span className="font-medium text-ink-muted">(facultatif)</span></p>
      <p className="mt-0.5 text-xs font-medium text-ink-muted">
        À renseigner avant les quantités. Il remplace le barème pour toute la commande{gamme ? ` (${gamme})` : ""}.
      </p>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Le prix négocié est celui de…">
        {choix.map((c) => {
          const actif = etat.unite === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={actif}
              onClick={() => onChange({ ...etat, unite: c.id })}
              className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition ${actif ? "border-brass bg-brass/10" : "border-line bg-bg-card hover:border-brass/60"}`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${actif ? "bg-brass text-white" : "bg-bg-elevated text-ink-muted"}`}>
                <IconBox className={c.id === "CARTON" ? "h-5 w-5" : c.id === "PACK" ? "h-4 w-4" : "h-3.5 w-3.5"} />
              </span>
              <span>
                <span className="block text-sm font-bold text-ink">{c.titre}</span>
                <span className="block text-[11px] font-semibold text-ink-muted">{c.detail}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          inputMode="numeric"
          className="field-input !w-44"
          placeholder="Tarif général"
          value={affiche}
          onChange={(e) => saisir(e.target.value)}
          aria-label={bouteille ? "Prix négocié de la bouteille en FCFA" : pack ? "Prix négocié du pack de 6 bouteilles en FCFA" : "Prix négocié du carton de 24 bouteilles en FCFA"}
        />
        <span className="text-xs font-bold text-ink-muted">{bouteille ? "FCFA / bouteille" : pack ? "FCFA / pack de 6 bouteilles" : "FCFA / carton de 24 bouteilles"}</span>
        {etat.prix && (
          <button type="button" className="text-xs font-bold text-brass hover:underline" onClick={() => onChange({ ...etat, prix: "" })}>
            Tarif général
          </button>
        )}
      </div>

      {prix > 0 && (
        <p className="mt-2 rounded-md bg-brass/10 px-3 py-1.5 text-xs font-semibold text-ink">
          {bouteille ? (
            <>
              1 bouteille = <span className="montant font-bold">{prixBouteille(prix)}</span> FCFA · soit <span className="montant font-bold">{prixPack(prix)}</span> FCFA le pack de 6 · <span className="montant font-bold">{nombreFr(prix)}</span> FCFA le carton de 24
            </>
          ) : pack ? (
            <>
              1 pack de 6 bouteilles = <span className="montant font-bold">{prixPack(prix)}</span> FCFA · soit <span className="montant font-bold">{nombreFr(prix)}</span> FCFA le carton de 24 · <span className="montant font-bold">{prixBouteille(prix)}</span> FCFA la bouteille
            </>
          ) : (
            <>
              1 carton de 24 bouteilles = <span className="montant font-bold">{nombreFr(prix)}</span> FCFA · soit <span className="montant font-bold">{prixPack(prix)}</span> FCFA le pack de 6 · <span className="montant font-bold">{prixBouteille(prix)}</span> FCFA la bouteille
            </>
          )}
        </p>
      )}

      <p className="mt-1.5 text-xs font-medium text-ink-muted">
        {prixBase > 0 ? <>Prix de base : <span className="montant font-bold">{nombreFr(prixBase)}</span> FCFA le carton ({prixPack(prixBase)} le pack de 6, {prixBouteille(prixBase)} la bouteille). </> : null}
        {memo ? <>Prix enregistré pour ce client : <span className="montant font-bold text-ink">{nombreFr(memo)}</span> FCFA le carton ({prixPack(memo)} le pack de 6, {prixBouteille(memo)} la bouteille).</> : null}
      </p>
      {!estDivers && (modifie || (memo && !prix)) && (
        <label className="mt-2 flex items-center gap-2 text-xs font-bold text-ink">
          <input type="checkbox" checked={etat.memoriser} onChange={(e) => onChange({ ...etat, memoriser: e.target.checked })} />
          {prix > 0 ? "Enregistrer ce prix pour ce client (prochaines commandes)" : "Supprimer le prix enregistré de ce client"}
        </label>
      )}
      {estDivers && <p className="mt-2 text-xs text-ink-muted">Client divers : le prix n'est valable que pour cette commande.</p>}
    </div>
  );
}
