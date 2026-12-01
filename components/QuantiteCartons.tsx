"use client";

import { IconBox } from "@/components/icons";
import { decomposerCartons, enBouteilles, formaterPacks } from "@/lib/quantites";

/**
 * Quantité sans fraction : un compteur de cartons (24 bouteilles) et un compteur de packs de 6 bouteilles.
 * En interne la valeur reste en cartons (1 pack = 0,25 carton), donc le prix et le stock ne changent pas.
 * Le « + » des packs passe automatiquement au carton suivant après 3 packs (4 packs = 1 carton).
 */
export default function QuantiteCartons({
  valeur,
  onChange,
  libelle,
  compact = false,
}: {
  valeur: number;
  onChange: (q: number) => void;
  libelle: string;
  compact?: boolean;
}) {
  const { cartons, packs } = decomposerCartons(valeur);
  const bouton = "btn-secondary h-8 w-8 !px-0 text-base leading-none";
  const total = cartons + packs / 4;

  const Compteur = ({ titre, aide, n, moins, plus, saisie }: { titre: string; aide: string; n: number; moins: () => void; plus: () => void; saisie?: (v: number) => void }) => (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted" title={aide}>
        {titre}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" className={bouton} onClick={moins} disabled={n <= 0 && (saisie ? true : total <= 0)} aria-label={`Retirer : ${titre} — ${libelle}`}>
          −
        </button>
        {saisie ? (
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            className={`field-input ${compact ? "w-[3.5rem]" : "w-[4rem]"} text-center`}
            value={n}
            aria-label={`${titre} de ${libelle}`}
            onChange={(e) => saisie(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
        ) : (
          <span className={`flex h-[50px] ${compact ? "w-[3.5rem]" : "w-[4rem]"} items-center justify-center rounded-md border border-line bg-bg-card text-base font-semibold text-ink`} aria-label={`${titre} de ${libelle}`}>
            {n}
          </span>
        )}
        <button type="button" className={bouton} onClick={plus} aria-label={`Ajouter : ${titre} — ${libelle}`}>
          +
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-start justify-end gap-3">
        <Compteur
          titre="Cartons · 24 btl"
          aide="1 carton = 24 bouteilles"
          n={cartons}
          moins={() => onChange(Math.max(0, total - 1))}
          plus={() => onChange(total + 1)}
          saisie={(v) => onChange(v + packs / 4)}
        />
        <Compteur titre="Packs · 6 btl" aide="1 pack = 6 bouteilles (4 packs = 1 carton)" n={packs} moins={() => onChange(Math.max(0, total - 0.25))} plus={() => onChange(total + 0.25)} />
      </div>
      {valeur > 0 && (
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
          <IconBox className="h-3.5 w-3.5 text-brass" />
          {formaterPacks(valeur)} · <b className="text-ink">{enBouteilles(valeur)} bouteilles</b>
        </p>
      )}
    </div>
  );
}
