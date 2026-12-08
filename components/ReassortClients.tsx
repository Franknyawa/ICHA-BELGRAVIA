"use client";

import { useEffect, useState } from "react";
import { IconRefresh } from "@/components/icons";
import { Spinner } from "@/components/Spinner";
import { nombreFr } from "@/lib/format";
import type { StatsReassort, Periode } from "@/lib/reassort";

const PERIODES: { cle: Periode; label: string }[] = [
  { cle: "7", label: "7 jours" },
  { cle: "30", label: "30 jours" },
  { cle: "tout", label: "Tout" },
];

const pct = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

/** Réassort des clients : part des commandes qui viennent de clients déjà servis, et par commercial. */
export default function ReassortClients() {
  const [periode, setPeriode] = useState<Periode>("30");
  const [stats, setStats] = useState<StatsReassort | null>(null);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    setErreur("");
    fetch(`/api/tableau-de-bord/reassort?periode=${periode}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Erreur de chargement.");
        setStats(d);
      })
      .catch((e) => setErreur((e as Error).message));
  }, [periode]);

  return (
    <section className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="section-eyebrow !mb-0">
          <IconRefresh className="h-4 w-4" />
          Réassort des clients
        </p>
        <div className="flex gap-1.5" role="tablist" aria-label="Période">
          {PERIODES.map((p) => (
            <button
              key={p.cle}
              type="button"
              role="tab"
              aria-selected={periode === p.cle}
              onClick={() => setPeriode(p.cle)}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors ${periode === p.cle ? "border-brass bg-brass text-white" : "border-line text-ink-muted hover:border-brass hover:text-brass"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {erreur && <p className="text-sm text-danger">{erreur}</p>}
      {!stats && !erreur && (
        <div className="flex justify-center py-8">
          <Spinner className="h-5 w-5" />
        </div>
      )}

      {stats && (
        <>
          <div className="mb-4 grid gap-4 md:grid-cols-2">
            <div className="field-card">
              <p className="section-eyebrow">Réassort général</p>
              <p className="montant text-3xl text-ink">{pct(stats.general.pctReassort)}</p>
              <p className="mt-1 text-xs font-medium text-ink-muted">
                {nombreFr(stats.general.reassorts)} commande{stats.general.reassorts > 1 ? "s" : ""} de réassort sur {nombreFr(stats.general.commandes)} ({nombreFr(stats.general.nouveaux)} nouveau{stats.general.nouveaux > 1 ? "x" : ""} client{stats.general.nouveaux > 1 ? "s" : ""})
              </p>
            </div>
            <div className="field-card">
              <p className="section-eyebrow">Taux de réassort des anciens clients</p>
              <p className="montant text-3xl text-ink">{pct(stats.anciens.pct)}</p>
              <p className="mt-1 text-xs font-medium text-ink-muted">
                {nombreFr(stats.anciens.recommandes)} client{stats.anciens.recommandes > 1 ? "s ont recommandé" : " a recommandé"} sur {nombreFr(stats.anciens.base)} ayant déjà acheté
                {periode === "tout" ? " (2 commandes ou plus)" : ""}
              </p>
            </div>
          </div>

          <div className="field-card overflow-x-auto !p-0">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-right text-[11px] font-bold uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-3 text-left">Commercial</th>
                  <th className="px-3 py-3">Commandes</th>
                  <th className="px-3 py-3">Nouveaux</th>
                  <th className="px-3 py-3">Réassorts</th>
                  <th className="px-3 py-3">% réassort</th>
                  <th className="px-4 py-3">Clients qui recommandent</th>
                </tr>
              </thead>
              <tbody>
                {stats.parCommercial.map((l) => (
                  <tr key={l.commercialId} className="border-b border-line/60 text-right last:border-0">
                    <td className="px-4 py-2.5 text-left font-semibold text-ink">{l.nom}</td>
                    <td className="montant px-3 py-2.5">{l.commandes}</td>
                    <td className="montant px-3 py-2.5">{l.nouveaux}</td>
                    <td className="montant px-3 py-2.5">{l.reassorts}</td>
                    <td className={`montant px-3 py-2.5 font-bold ${l.pctReassort >= 30 ? "text-ok" : "text-ink"}`}>{pct(l.pctReassort)}</td>
                    <td className="px-4 py-2.5">
                      <b className="text-ink">
                        {l.clientsRecommandes} / {l.clientsBase}
                      </b>{" "}
                      <span className="text-ink-muted">({pct(l.pctRecommande)})</span>
                    </td>
                  </tr>
                ))}
                {stats.parCommercial.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-ink-muted">Aucun commercial.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] font-medium text-ink-muted">Une commande annulée n'est pas comptée. La 1re commande d'un point de vente est un « nouveau client », les suivantes du réassort.</p>
        </>
      )}
    </section>
  );
}
