"use client";

import { formaterQuantiteLigne } from "@/lib/quantites";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { nombreFr } from "@/lib/format";
import { libelleTypes } from "@/lib/typesEtablissement";
import { IconStorefront, IconPhone, IconPin, IconReceipt, IconClipboard, IconCamera, IconClose } from "@/components/icons";
import { Spinner, ChargementPage } from "@/components/Spinner";
import DetailVisite, { type VisiteDetail } from "@/components/DetailVisite";

type Ligne = { id: string; quantite: number; prixUnitaire: string; produit: { nom: string } | null };
type Commande = {
  id: string;
  createdAt: string;
  montantTotal: string;
  modePaiement: string;
  resteAPayer: string;
  commercial: { nom: string; prenom: string };
  lignes: Ligne[];
};
type Visite = VisiteDetail;
type Photo = { id: string; url: string; createdAt: string };
type Fiche = {
  id: string;
  nomEtablissement: string;
  nomVendeur: string | null;
  telVendeur: string | null;
  nomPatron: string | null;
  telPatron: string | null;
  quartier: string | null;
  repereQuartier: string | null;
  statut: string;
  latitude: string | null;
  longitude: string | null;
  ville: { nom: string } | null;
  type: { nom: string } | null;
  typesLies?: { type: { nom: string } }[];
  typeAutrePrecision?: string | null;
  createdBy: { nom: string; prenom: string };
  createdAt: string;
  visites: Visite[];
  commandes: Commande[];
  photos: Photo[];
};

const MODE_LABEL: Record<string, string> = {
  ESPECES: "Espèces",
  MOBILE_MONEY: "Mobile Money",
  CREDIT_PARTIEL: "Crédit partiel",
  CREDIT_TOTAL: "Crédit total",
};

export default function FichePointVentePage() {
  const { id } = useParams<{ id: string }>();
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const [chargement, setChargement] = useState(true);
  const [voitCommandes, setVoitCommandes] = useState(true);
  const [photoAgrandie, setPhotoAgrandie] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/points-vente/${id}`)
      .then((r) => r.json())
      .then((d) => { setFiche(d.pointVente); setVoitCommandes(d.voitCommandes !== false); })
      .finally(() => setChargement(false));
  }, [id]);

  useEffect(() => {
    if (!photoAgrandie) return;
    const fermer = (e: KeyboardEvent) => { if (e.key === "Escape") setPhotoAgrandie(null); };
    window.addEventListener("keydown", fermer);
    return () => window.removeEventListener("keydown", fermer);
  }, [photoAgrandie]);

  // Lien direct vers une visite (#visite-ID) : on l'ouvre et on y défile.
  useEffect(() => {
    if (!fiche || typeof window === "undefined" || !window.location.hash.startsWith("#visite-")) return;
    const el = document.getElementById(window.location.hash.slice(1)) as HTMLDetailsElement | null;
    if (el) { el.open = true; el.scrollIntoView({ block: "start" }); }
  }, [fiche]);

  if (chargement) return <ChargementPage label="Chargement de la fiche…" />;
  if (!fiche) return <p className="text-sm text-danger">Fiche introuvable.</p>;

  const montantTotalCommandes = fiche.commandes.reduce((s, c) => s + Number(c.montantTotal), 0);
  const resteAPayerTotal = fiche.commandes.reduce((s, c) => s + Number(c.resteAPayer), 0);

  return (
    <div className="w-full">
      <Link href="/points-de-vente" className="mb-3 inline-block text-sm text-ink-muted hover:text-brass">
        ← Tous les points de vente
      </Link>

      <div className="field-card mb-5">
        <h1 className="mb-1 flex items-center gap-2 font-display text-2xl text-ink">
          <IconStorefront className="h-5 w-5 text-brass" />
          {fiche.nomEtablissement}
        </h1>
        <p className="mb-4 text-sm text-ink-muted">
          {libelleTypes(fiche) === "—" ? "Type non renseigné" : libelleTypes(fiche)} · {fiche.ville?.nom || "Ville non renseignée"}
          {fiche.quartier ? ` · ${fiche.quartier}` : ""}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-bg-elevated p-3">
            <p className="section-eyebrow mb-1">
              <IconClipboard className="h-4 w-4" />
              Interlocuteur
            </p>
            <p className="text-sm text-ink">{fiche.nomVendeur || "Non renseigné"}</p>
            {fiche.telVendeur && <p className="text-sm text-ink-muted">Contact : {fiche.telVendeur}</p>}
            {(fiche.nomPatron || fiche.telPatron) && (
              <p className="text-sm text-ink-muted">
                Patron : {[fiche.nomPatron, fiche.telPatron].filter(Boolean).join(" — ")}
              </p>
            )}
          </div>
          <div className="rounded-lg bg-bg-elevated p-3">
            <p className="section-eyebrow mb-1">
              <IconPin className="h-4 w-4" />
              Localisation
            </p>
            <p className="text-sm text-ink">{fiche.repereQuartier || "Repère non renseigné"}</p>
            {fiche.latitude && fiche.longitude && (
              <a
                href={`https://www.google.com/maps?q=${fiche.latitude},${fiche.longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-brass hover:underline"
              >
                Voir sur la carte
              </a>
            )}
          </div>
        </div>

        <p className="mt-3 text-xs text-ink-muted">
          Recensé par {fiche.createdBy.prenom} {fiche.createdBy.nom} le{" "}
          {new Date(fiche.createdAt).toLocaleDateString("fr-FR")}
        </p>
      </div>

      <div className={`mb-5 grid gap-3 ${voitCommandes ? "sm:grid-cols-3" : "sm:grid-cols-1"}`}>
        <div className="field-card text-center">
          <p className="montant text-2xl text-ink">{fiche.visites.length}</p>
          <p className="text-xs text-ink-muted">Visite(s)</p>
        </div>
        {voitCommandes && (<>
        <div className="field-card text-center">
          <p className="montant text-2xl text-ink">{nombreFr(montantTotalCommandes)}</p>
          <p className="text-xs text-ink-muted">Total commandé (FCFA)</p>
        </div>
        <div className="field-card text-center">
          <p className={`montant text-2xl ${resteAPayerTotal > 0 ? "text-danger" : "text-ok"}`}>
            {nombreFr(resteAPayerTotal)}
          </p>
          <p className="text-xs text-ink-muted">Reste à payer (FCFA)</p>
        </div>
        </>)}
      </div>

      <div className="mb-5">
        <h2 className="mb-2 flex items-center gap-2 text-lg text-ink">
          <IconCamera className="h-4 w-4 text-brass" />
          Photos ({fiche.photos.length})
        </h2>
        {fiche.photos.length === 0 ? (
          <p className="field-card text-center text-sm text-ink-muted">Aucune photo pour ce point de vente.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {fiche.photos.map((p) => (
              <button
                key={p.id}
                onClick={() => setPhotoAgrandie(p.url)}
                className="group aspect-square overflow-hidden rounded-lg border border-line bg-bg-elevated"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt="Photo terrain"
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                    e.currentTarget.parentElement?.insertAdjacentHTML(
                      "beforeend",
                      '<span class="flex h-full items-center justify-center p-1 text-center text-[10px] text-danger">Image indisponible</span>'
                    );
                  }}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {voitCommandes && (
      <div className="mb-5">
        <h2 className="mb-2 flex items-center gap-2 text-lg text-ink">
          <IconReceipt className="h-4 w-4 text-brass" />
          Commandes ({fiche.commandes.length})
        </h2>
        <div className="space-y-2">
          {fiche.commandes.map((c) => (
            <div key={c.id} className="field-card">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-sm text-ink-muted">
                  {new Date(c.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} ·{" "}
                  {c.commercial.prenom} {c.commercial.nom} · {MODE_LABEL[c.modePaiement] || c.modePaiement}
                </p>
                <span className="montant text-lg text-ink">{nombreFr(c.montantTotal)}</span>
              </div>
              <p className="text-xs text-ink-muted">
                {c.lignes.map((l) => `${formaterQuantiteLigne(l.quantite)}× ${l.produit?.nom}`).join(" · ")}
              </p>
              {Number(c.resteAPayer) > 0 && (
                <p className="mt-1 text-xs font-medium text-danger">
                  Reste à payer : {nombreFr(Number(c.resteAPayer))} FCFA
                </p>
              )}
            </div>
          ))}
          {fiche.commandes.length === 0 && (
            <p className="field-card text-center text-sm text-ink-muted">Aucune commande pour ce point de vente.</p>
          )}
        </div>
      </div>
      )}

      <div>
        <h2 className="mb-2 flex items-center gap-2 text-lg text-ink">
          <IconPhone className="h-4 w-4 text-brass" />
          Historique des visites ({fiche.visites.length})
        </h2>
        <div className="space-y-2">
          {fiche.visites.map((v, i) => (
            <details key={v.id} id={`visite-${v.id}`} open={i === 0} className="group field-card !p-0">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="text-sm font-bold text-ink">
                  {new Date(v.dateVisite).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })} · {v.commercial.prenom} {v.commercial.nom}
                </span>
                <span className="text-xs font-semibold text-ink-muted">
                  Potentiel : {v.potentielEstime || "—"} · Veut commander : {v.veutCommander === null ? "—" : v.veutCommander ? "Oui" : "Non"}
                </span>
              </summary>
              <div className="border-t border-line p-3">
                <DetailVisite v={v} />
              </div>
            </details>
          ))}
          {fiche.visites.length === 0 && (
            <p className="field-card text-center text-sm text-ink-muted">Aucune visite enregistrée.</p>
          )}
        </div>
      </div>

      {photoAgrandie && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setPhotoAgrandie(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Photo agrandie"
        >
          <button
            type="button"
            aria-label="Fermer la photo"
            onClick={(e) => { e.stopPropagation(); setPhotoAgrandie(null); }}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <IconClose className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoAgrandie}
            alt="Photo terrain agrandie"
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        </div>
      )}
    </div>
  );
}
