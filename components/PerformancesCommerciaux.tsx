"use client";

import { useEffect, useState } from "react";
import { IconUsers, IconTarget } from "@/components/icons";
import { Spinner } from "@/components/Spinner";
import { nombreFr } from "@/lib/format";
import type { Mesures, PerformanceCommercial } from "@/lib/performances";

type Periode = "jour" | "semaine" | "mois";
const PERIODES: { cle: Periode; label: string }[] = [
  { cle: "jour", label: "Aujourd'hui" },
  { cle: "semaine", label: "Semaine" },
  { cle: "mois", label: "Mois" },
];

const LIGNES: { label: string; valeur: (m: Mesures) => string; sous?: (m: Mesures) => string | null; fort?: boolean; alerte?: boolean }[] = [
  { label: "Chiffre d'affaires", valeur: (m) => nombreFr(m.chiffreAffaires), fort: true },
  { label: "Cartons vendus", valeur: (m) => nombreFr(m.cartons), sous: (m) => (m.cartons > 0 ? `${nombreFr(m.bouteilles)} bouteilles` : null) },
  { label: "Commandes", valeur: (m) => nombreFr(m.commandes) },
  { label: "Visites", valeur: (m) => nombreFr(m.visites) },
  { label: "Nouveaux PV", valeur: (m) => nombreFr(m.nouveauxPv) },
  { label: "Encaissé", valeur: (m) => nombreFr(m.encaisse) },
  { label: "Reste à encaisser", valeur: (m) => nombreFr(m.resteAEncaisser), alerte: true },
];

const initiales = (c: { prenom: string; nom: string }) => `${c.prenom?.[0] || ""}${c.nom?.[0] || ""}`.toUpperCase() || "?";

/** Fiche de performances d'un commercial : indicateurs en lignes, périodes en colonnes. */
export function CartePerformance({ p, avecNom = true }: { p: PerformanceCommercial; avecNom?: boolean }) {
  const ca = p.mois.chiffreAffaires;
  const obj = p.objectifMois.chiffreAffaires;
  const pct = obj > 0 ? Math.round((ca / obj) * 100) : null;
  return (
    <article className="field-card !p-0 overflow-hidden">
      {avecNom && (
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass/10 font-menu text-sm font-extrabold text-brass">{initiales(p.commercial)}</span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base text-ink">
              {p.commercial.prenom} {p.commercial.nom}
            </h3>
            <p className="text-xs font-medium text-ink-muted">
              {p.jour.commandes + p.jour.visites + p.jour.nouveauxPv === 0 ? "Pas encore d'activité aujourd'hui" : "Actif aujourd'hui"}
            </p>
          </div>
        </header>
      )}

      {obj > 0 && (
        <div className="border-b border-line px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-ink-muted">
            <span className="flex items-center gap-1.5">
              <IconTarget className="h-3.5 w-3.5 text-brass" />
              Objectif du mois : {nombreFr(obj)} FCFA
            </span>
            <span className={pct !== null && pct >= 100 ? "font-bold text-ok" : "font-bold text-ink"}>{pct} %</span>
          </div>
          <div className="relative h-2 w-full rounded-full bg-bg-elevated">
            <div
              className={`h-2 rounded-full ${pct! >= 100 ? "bg-ok" : pct! >= p.avancementMois * 90 ? "bg-ok/80" : pct! >= p.avancementMois * 60 ? "bg-warn" : "bg-danger"}`}
              style={{ width: `${Math.min(100, pct!)}%` }}
            />
            {p.avancementMois < 1 && <span className="absolute -top-1 bottom-[-4px] w-0.5 rounded bg-ink/50" style={{ left: `${p.avancementMois * 100}%` }} title="Rythme attendu" />}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-ink-muted">
              <th className="px-4 py-2 text-left font-medium"> </th>
              {PERIODES.map((x) => (
                <th key={x.cle} className="px-3 py-2 text-right font-semibold">
                  {x.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LIGNES.map((l) => (
              <tr key={l.label} className="border-t border-line/70">
                <td className="whitespace-nowrap px-4 py-2 text-ink-muted">{l.label}</td>
                {PERIODES.map((x) => {
                  const m = p[x.cle];
                  const sous = l.sous?.(m);
                  const danger = l.alerte && l.valeur(m) !== "0";
                  return (
                    <td key={x.cle} className={`montant px-3 py-2 text-right ${l.fort ? "text-ink" : "text-ink"} ${danger ? "!text-danger" : ""}`}>
                      {l.valeur(m)}
                      {sous && <span className="block font-sans text-[11px] font-medium tracking-normal text-ink-muted">{sous}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line/70 px-4 py-2 text-[11px] font-medium text-ink-muted">
        Montants en FCFA, commandes validées.
        {p.enAttente.commandes > 0 && (
          <span className="text-warn">
            {" "}
            {p.enAttente.commandes} commande{p.enAttente.commandes > 1 ? "s" : ""} en attente de validation ({nombreFr(p.enAttente.montant)} FCFA).
          </span>
        )}
      </p>
    </article>
  );
}

/** Section du tableau de bord admin : une fiche par commercial, classées par chiffre d'affaires du mois. */
export default function PerformancesEquipe() {
  const [lignes, setLignes] = useState<PerformanceCommercial[] | null>(null);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    fetch("/api/performances")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Erreur de chargement.");
        setLignes([...d.lignes].sort((a: PerformanceCommercial, b: PerformanceCommercial) => b.mois.chiffreAffaires - a.mois.chiffreAffaires));
      })
      .catch((e) => setErreur((e as Error).message));
  }, []);

  return (
    <section className="mt-8">
      <p className="section-eyebrow mb-1">
        <IconUsers className="h-4 w-4" />
        Performances par commercial
      </p>
      <p className="mb-3 text-xs font-medium text-ink-muted">Détail de chaque commercial : aujourd'hui, cette semaine (depuis lundi) et ce mois.</p>
      {erreur && <p className="text-sm text-danger">{erreur}</p>}
      {!lignes && !erreur && (
        <div className="flex justify-center py-8">
          <Spinner className="h-5 w-5" />
        </div>
      )}
      {lignes && lignes.length === 0 && <p className="field-card py-6 text-center text-sm text-ink-muted">Aucun commercial actif.</p>}
      {lignes && lignes.length > 0 && (
        <div className="grid gap-4 xl:grid-cols-2">
          {lignes.map((p) => (
            <CartePerformance key={p.commercial.id} p={p} />
          ))}
        </div>
      )}
    </section>
  );
}
