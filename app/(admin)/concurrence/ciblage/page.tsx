"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IconTrend, IconDownload, IconPrinter } from "@/components/icons";
import { exporterRapportPdf } from "@/lib/rapportPdf";
import { telechargerCsv } from "@/lib/csv";
import { NOM_APP } from "@/lib/marque";
import { Spinner, ChargementPage } from "@/components/Spinner";
import type { RapportCiblage } from "@/lib/concurrence";
import { nombreFr } from "@/lib/format";

const MARQUES_DEFAUT = ["Ice", "Guinness", "Bavaria", "Heineken", "1664"];
const LIBELLE_POTENTIEL: Record<string, string> = { FORT: "Fort potentiel", MOYEN: "Potentiel moyen", FAIBLE: "Faible potentiel", TOUS: "Tous les potentiels" };
const LIBELLE_CAPACITE: Record<string, string> = { MOINS_20: "Moins de 20 places", DE_20_A_50: "20 à 50 places", DE_50_A_100: "50 à 100 places", PLUS_100: "Plus de 100 places" };
const FILTRES_DEFAUT = { dateFrom: "", dateTo: "", villeId: "", quartier: "", potentiel: "FORT", capacite: "", typeMode: "inclure" as "inclure" | "exclure" };
const fcfa = (n: number | null) => (n === null ? "—" : `${nombreFr(n)} FCFA`);
const pct = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

export default function CiblagePage() {
  const [filtres, setFiltres] = useState(FILTRES_DEFAUT);
  const [marques, setMarques] = useState<string[]>(MARQUES_DEFAUT);
  const [nouvelle, setNouvelle] = useState("");
  const [villes, setVilles] = useState<{ id: string; nom: string }[]>([]);
  const [types, setTypes] = useState<{ id: string; nom: string }[]>([]);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [rapport, setRapport] = useState<RapportCiblage | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState("");
  const [exportEnCours, setExportEnCours] = useState<"pdf" | "csv" | null>(null);

  useEffect(() => {
    fetch("/api/referentiels").then((r) => r.json()).then((d) => { setVilles(d.villes || []); setTypes(d.types || []); }).catch(() => {});
  }, []);

  useEffect(() => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(filtres)) if (v && k !== "typeMode") s.set(k, v);
    if (typeIds.length) {
      s.set("typeIds", typeIds.join(","));
      s.set("typeMode", filtres.typeMode);
    }
    if (marques.length) s.set("marques", marques.join(","));
    setChargement(true);
    setErreur("");
    const t = setTimeout(
      () =>
        fetch(`/api/rapports/concurrence/ciblage?${s}`)
          .then(async (r) => {
            if (!r.ok) throw new Error();
            setRapport(await r.json());
          })
          .catch(() => setErreur("Impossible de charger le rapport."))
          .finally(() => setChargement(false)),
      filtres.quartier ? 350 : 0
    );
    return () => clearTimeout(t);
  }, [filtres, typeIds, marques]);

  function ajouterMarque() {
    const m = nouvelle.trim();
    if (m && !marques.some((x) => x.toLowerCase() === m.toLowerCase()) && marques.length < 12) setMarques([...marques, m]);
    setNouvelle("");
  }

  const resumeFiltres = () => {
    const p: string[] = [LIBELLE_POTENTIEL[filtres.potentiel] ?? filtres.potentiel];
    p.push(`Marques : ${marques.join(", ")}`);
    if (filtres.capacite) p.push(LIBELLE_CAPACITE[filtres.capacite]);
    if (filtres.dateFrom || filtres.dateTo) p.push(`Période : ${filtres.dateFrom || "…"} → ${filtres.dateTo || "…"}`);
    const ville = villes.find((v) => v.id === filtres.villeId);
    if (ville) p.push(`Ville : ${ville.nom}`);
    if (filtres.quartier) p.push(`Quartier : ${filtres.quartier}`);
    if (typeIds.length) {
      const noms = types.filter((t) => typeIds.includes(t.id)).map((t) => t.nom).join(", ");
      p.push(filtres.typeMode === "exclure" ? `Tous types sauf : ${noms}` : `Types : ${noms}`);
    }
    p.push(`${rapport?.pointsAvecCible ?? 0} point(s) sur ${rapport?.totalPoints ?? 0}`);
    return p.join(" · ");
  };

  const lieu = (q: { quartier: string | null; ville: string | null }) => [q.quartier, q.ville].filter(Boolean).join(", ") || "—";
  const cellule = (m: { vues: number; frequencePct: number; dernierPrix: number | null }, nbVisites: number) =>
    m.vues === 0 ? "—" : `${m.vues}/${nbVisites} visite${nbVisites > 1 ? "s" : ""}${m.dernierPrix ? ` · ${nombreFr(m.dernierPrix)}` : ""}`;

  async function exporterPdf() {
    if (!rapport) return;
    setExportEnCours("pdf");
    try {
      const lignes: Record<string, string | number>[] = [];
      lignes.push({ __groupe: "Synthèse par marque" });
      for (const m of rapport.parMarque)
        lignes.push({
          point: m.nom,
          lieu: `${m.nbPoints} point${m.nbPoints > 1 ? "s" : ""} (${pct(m.pourcentage)})`,
          tel: "",
          nb: "",
          ...Object.fromEntries(rapport.marquesCibles.map((c) => [`m_${c}`, c === m.nom ? (m.prixMoyen ? `moy. ${nombreFr(m.prixMoyen)} (${nombreFr(m.prixMin ?? 0)}–${nombreFr(m.prixMax ?? 0)})` : "—") : ""])),
        });
      lignes.push({ __groupe: "Points de vente à visiter (les plus fournis en premier)" });
      for (const p of rapport.points)
        lignes.push({
          point: p.nom,
          lieu: lieu(p),
          tel: p.telephone ?? "—",
          nb: `${p.nbMarques}/${rapport.marquesCibles.length}`,
          ...Object.fromEntries(p.marques.map((m) => [`m_${m.marque}`, cellule(m, p.nbVisites)])),
        });
      await exporterRapportPdf({
        titre: "Points de vente à cibler",
        sousTitre: resumeFiltres(),
        colonnes: [
          { cle: "point", label: "Point de vente" },
          { cle: "lieu", label: "Quartier / ville" },
          { cle: "tel", label: "Téléphone" },
          { cle: "nb", label: "Marques", droite: true },
          ...rapport.marquesCibles.map((c) => ({ cle: `m_${c}`, label: c })),
        ],
        lignes,
        totaux: {},
      });
    } finally {
      setExportEnCours(null);
    }
  }

  function exporterCsv() {
    if (!rapport) return;
    setExportEnCours("csv");
    try {
      const entetes = ["Point de vente", "Ville", "Quartier", "Types", "Potentiel", "Capacité", "Téléphone", "Visites", "Marques cibles présentes"];
      for (const c of rapport.marquesCibles) entetes.push(`${c} - visites où vue`, `${c} - fréquence %`, `${c} - dernier prix (FCFA)`, `${c} - prix moyen (FCFA)`);
      const lignes = rapport.points.map((p) => {
        const l: (string | number | null)[] = [p.nom, p.ville, p.quartier, p.types, p.potentiel ? LIBELLE_POTENTIEL[p.potentiel] ?? p.potentiel : "", p.capacite ? LIBELLE_CAPACITE[p.capacite] : "", p.telephone, p.nbVisites, p.nbMarques];
        for (const m of p.marques) l.push(m.vues, m.vues ? m.frequencePct : null, m.dernierPrix, m.prixMoyen);
        return l;
      });
      telechargerCsv("points-a-cibler", entetes, lignes);
    } finally {
      setExportEnCours(null);
    }
  }

  const aDesDonnees = (rapport?.points.length ?? 0) > 0;

  return (
    <div className="pb-16">
      <div className="mb-5 hidden print:block">
        <h1 className="font-display text-2xl text-ink">{NOM_APP} — Points de vente à cibler</h1>
        <p className="text-sm text-ink-muted">{resumeFiltres()}</p>
        <p className="text-xs text-ink-muted">Généré le {new Date().toLocaleDateString("fr-FR")}</p>
      </div>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 no-print">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl text-ink">
            <IconTrend className="h-5 w-5 text-brass" />
            Points de vente à cibler
          </h1>
          <p className="text-sm text-ink-muted">
            Où se vendent {marques.join(", ")} : noms des points, fréquence de relevé et prix, pour orienter les descentes terrain.{" "}
            <Link href="/concurrence" className="underline hover:text-brass">Vue par marque</Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={!aDesDonnees || exportEnCours !== null} onClick={exporterPdf}>
            {exportEnCours === "pdf" ? <Spinner className="h-4 w-4" /> : <IconDownload className="h-4 w-4" />}
            PDF
          </button>
          <button className="btn-secondary" disabled={!aDesDonnees || exportEnCours !== null} onClick={exporterCsv}>
            <IconDownload className="h-4 w-4" />
            Excel (CSV)
          </button>
          <button className="btn-secondary" disabled={!aDesDonnees} onClick={() => window.print()}>
            <IconPrinter className="h-4 w-4" />
            Imprimer
          </button>
        </div>
      </div>

      <div className="field-card mb-6 space-y-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            Du
            <input type="date" className="field-input max-w-[160px]" value={filtres.dateFrom} onChange={(e) => setFiltres({ ...filtres, dateFrom: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            au
            <input type="date" className="field-input max-w-[160px]" value={filtres.dateTo} onChange={(e) => setFiltres({ ...filtres, dateTo: e.target.value })} />
          </label>
          <select className="field-input max-w-[180px]" value={filtres.villeId} onChange={(e) => setFiltres({ ...filtres, villeId: e.target.value })} aria-label="Ville">
            <option value="">Toutes les villes</option>
            {villes.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
          </select>
          <input className="field-input max-w-[180px]" placeholder="Quartier…" value={filtres.quartier} onChange={(e) => setFiltres({ ...filtres, quartier: e.target.value })} />
          <select className="field-input max-w-[190px]" value={filtres.potentiel} onChange={(e) => setFiltres({ ...filtres, potentiel: e.target.value })} aria-label="Potentiel">
            {Object.entries(LIBELLE_POTENTIEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="field-input max-w-[190px]" value={filtres.capacite} onChange={(e) => setFiltres({ ...filtres, capacite: e.target.value })} aria-label="Capacité">
            <option value="">Toutes capacités</option>
            {Object.entries(LIBELLE_CAPACITE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="section-eyebrow">Marques suivies</span>
          {marques.map((m) => (
            <span key={m} className="flex items-center gap-1.5 rounded-full border border-brass bg-brass/15 px-3 py-1 text-sm font-semibold text-brass">
              {m}
              <button type="button" aria-label={`Retirer ${m}`} onClick={() => setMarques(marques.filter((x) => x !== m))} className="hover:text-danger">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </span>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); ajouterMarque(); }} className="flex gap-2">
            <input className="field-input max-w-[170px]" placeholder="Ajouter une marque…" value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} />
            <button type="submit" className="btn-secondary" disabled={!nouvelle.trim()}>Ajouter</button>
          </form>
          {marques.join() !== MARQUES_DEFAUT.join() && (
            <button type="button" className="text-sm text-ink-muted underline hover:text-brass" onClick={() => setMarques(MARQUES_DEFAUT)}>Remettre la liste de départ</button>
          )}
        </div>

        {types.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="section-eyebrow">Types</span>
              <button type="button" className={`rounded-full border px-3 py-1 text-xs font-semibold ${filtres.typeMode === "inclure" ? "border-brass bg-brass/15 text-brass" : "border-line text-ink-muted"}`} onClick={() => setFiltres({ ...filtres, typeMode: "inclure" })}>Seulement</button>
              <button type="button" className={`rounded-full border px-3 py-1 text-xs font-semibold ${filtres.typeMode === "exclure" ? "border-danger bg-danger/10 text-danger" : "border-line text-ink-muted"}`} onClick={() => setFiltres({ ...filtres, typeMode: "exclure" })}>Tous sauf</button>
              {typeIds.length > 0 ? (
                <button type="button" className="text-sm text-ink-muted underline hover:text-brass" onClick={() => setTypeIds([])}>Tout désélectionner</button>
              ) : (
                <span className="text-xs text-ink-muted">Aucun type coché : tous inclus.</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {types.map((t) => {
                const coche = typeIds.includes(t.id);
                const exclu = coche && filtres.typeMode === "exclure";
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={coche}
                    onClick={() => setTypeIds(coche ? typeIds.filter((x) => x !== t.id) : [...typeIds, t.id])}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${
                      coche ? (exclu ? "border-danger bg-danger/10 text-danger line-through" : "border-brass bg-brass/15 text-brass") : "border-line text-ink-muted hover:border-brass hover:text-brass"
                    }`}
                  >
                    {t.nom}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {chargement && !rapport ? (
        <ChargementPage />
      ) : erreur ? (
        <p className="field-card text-sm text-danger">{erreur}</p>
      ) : rapport ? (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {rapport.parMarque.map((m) => (
              <div key={m.nom} className="field-card">
                <p className="section-eyebrow">{m.nom}</p>
                <p className="montant text-2xl text-ink">{m.nbPoints}</p>
                <p className="text-xs text-ink-muted">point{m.nbPoints > 1 ? "s" : ""} sur {rapport.totalPoints} · {pct(m.pourcentage)}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-ok" style={{ width: `${Math.min(100, m.pourcentage)}%` }} />
                </div>
                <p className="mt-2 text-sm text-ink">{m.prixMoyen ? `Prix moyen ${fcfa(m.prixMoyen)}` : "Prix non relevé"}</p>
                {m.prixMin !== null && m.prixMax !== null && m.prixMin !== m.prixMax && (
                  <p className="text-xs text-ink-muted">de {nombreFr(m.prixMin)} à {nombreFr(m.prixMax)} FCFA</p>
                )}
              </div>
            ))}
          </div>

          {rapport.points.length === 0 ? (
            <p className="field-card text-sm text-ink-muted">
              Aucun point ne correspond : {rapport.totalPoints} point(s) dans ce périmètre, aucune de ces marques relevée.
            </p>
          ) : (
            <div className="field-card overflow-x-auto p-0">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-muted">
                    <th className="px-4 py-3">Point de vente</th>
                    <th className="px-3 py-3">Téléphone</th>
                    <th className="px-3 py-3 text-center">Marques</th>
                    {rapport.marquesCibles.map((c) => <th key={c} className="px-3 py-3">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rapport.points.map((p) => (
                    <tr key={p.id} className="border-b border-line/60 align-top last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{p.nom}</p>
                        <p className="text-xs text-ink-muted">{lieu(p)}{p.types ? ` · ${p.types}` : ""}</p>
                        <p className="text-xs text-ink-muted">{p.nbVisites} visite{p.nbVisites > 1 ? "s" : ""}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink-muted">{p.telephone ?? "—"}</td>
                      <td className="px-3 py-3 text-center">
                        <span className="rounded-full bg-brass/15 px-2.5 py-1 text-xs font-bold text-brass">{p.nbMarques}/{rapport.marquesCibles.length}</span>
                      </td>
                      {p.marques.map((m) => (
                        <td key={m.marque} className="px-3 py-3">
                          {m.vues === 0 ? (
                            <span className="text-ink-muted">—</span>
                          ) : (
                            <>
                              <p className="font-semibold text-ink">{m.vues}/{p.nbVisites} <span className="text-xs font-normal text-ink-muted">({m.frequencePct} %)</span></p>
                              <p className="text-xs text-ink-muted">{m.dernierPrix ? fcfa(m.dernierPrix) : "prix non relevé"}</p>
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-ink-muted">
            Fréquence = nombre de visites où la marque a été relevée sur le nombre de visites du point dans la période. Le prix affiché est le dernier relevé.
          </p>
        </>
      ) : null}
    </div>
  );
}
