"use client";
import { Fragment, useRef, useState } from "react";
import { analyserExcel, importerFeuille, type FeuilleApercu } from "./actions";
import { lireBase64 } from "../components/outilsFichiers";

type Feuille = FeuilleApercu & { garder: boolean; annees: number[]; ouverte: boolean };

const compte = (f: Feuille, statut?: string) => f.postes.reduce((n, p) => n + p.candidats.filter((c) => !statut || (statut === "retenue" ? c.statut !== "recue" : c.statut === statut)).length, 0);

export default function ImportExcel() {
  const [feuilles, setFeuilles] = useState<Feuille[]>([]);
  const [message, setMessage] = useState("");
  const [enCours, setEnCours] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const maj = (i: number, x: Partial<Feuille>) => setFeuilles((l) => l.map((f, j) => (j === i ? { ...f, ...x } : f)));

  async function choisir(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setEnCours(true);
    setMessage("Lecture du tableau…");
    try {
      const r = await analyserExcel(await lireBase64(f));
      // « EN COURS » (sans année dans son nom) est décochée par défaut et s'ouvre poste par poste
      setFeuilles(r.map((x) => ({ ...x, garder: !!x.anneeFeuille && x.postes.length > 0, annees: x.postes.map((p) => p.anneeProposee), ouverte: !x.anneeFeuille })));
      setMessage(r.length ? "Vérifiez les chiffres et les années, puis importez." : "⚠ Aucune feuille reconnue (il faut une colonne « Poste » et une colonne « Noms »).");
    } catch (err: any) {
      setMessage("⚠ " + (err?.message || "Fichier illisible"));
    }
    setEnCours(false);
  }

  async function importer() {
    setEnCours(true);
    let postes = 0, candidats = 0;
    try {
      for (const f of feuilles.filter((x) => x.garder)) {
        setMessage(`Import de « ${f.nom} »…`);
        const r = await importerFeuille(f.nom, f.postes.map((p, i) => ({ ...p, annee: f.annees[i] })));
        postes += r.nbPostes;
        candidats += r.nbCandidats;
      }
      setMessage(`✓ ${postes} postes et ${candidats} candidatures importés.`);
      setFeuilles([]);
    } catch (err: any) {
      setMessage(`⚠ Arrêt après ${postes} postes importés : ${err?.message || "erreur"}. Relancez : les feuilles déjà importées seront remplacées, sans doublon.`);
    }
    setEnCours(false);
  }

  return (
    <div className="carte">
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => ref.current?.click()} disabled={enCours} className="bouton-principal">📊 Choisir le fichier Excel</button>
        <input ref={ref} type="file" accept=".xlsx" onChange={choisir} style={{ display: "none" }} />
        <span style={{ fontSize: 13 }}>{message}</span>
      </div>
      {feuilles.length > 0 && (
        <>
          <table className="tableau" style={{ marginTop: 14 }}>
            <thead><tr><th>Importer</th><th>Feuille</th><th>Année</th><th>Postes</th><th>Candidatures</th><th>Convoquées</th><th>Recrutées (jaune)</th></tr></thead>
            <tbody>
              {feuilles.map((f, i) => {
                const anneesDistinctes = Array.from(new Set(f.annees)).sort();
                return (
                  <Fragment key={f.nom}>
                    <tr>
                      <td><input type="checkbox" checked={f.garder} onChange={(e) => maj(i, { garder: e.target.checked })} /></td>
                      <td>{f.nom} {f.dejaImportee && <span style={{ fontSize: 11, background: "#FFF6D6", padding: "1px 6px", borderRadius: 10 }}>déjà importée : sera remplacée</span>}</td>
                      <td>
                        {anneesDistinctes.length === 1 ? (
                          <input type="number" value={anneesDistinctes[0]} onChange={(e) => maj(i, { annees: f.annees.map(() => Number(e.target.value)) })} style={{ width: 76 }} />
                        ) : <span>{anneesDistinctes.join(" / ")}</span>}
                        {" "}<button onClick={() => maj(i, { ouverte: !f.ouverte })} style={{ fontSize: 11 }}>{f.ouverte ? "Fermer" : "Poste par poste"}</button>
                      </td>
                      <td>{f.postes.length}</td>
                      <td>{compte(f)}</td>
                      <td>{compte(f, "retenue")}</td>
                      <td>{compte(f, "recrutee")}</td>
                    </tr>
                    {f.ouverte && (
                      <tr>
                        <td></td>
                        <td colSpan={6} style={{ background: "#FAFAF7" }}>
                          <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>Choisissez l'année de chaque poste :</div>
                          {f.postes.map((p, k) => (
                            <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0", borderTop: k ? "1px solid var(--color-ligne)" : "none", fontSize: 13 }}>
                              <span style={{ flex: 1 }}><b>{p.intitule}</b> <span style={{ color: "#888" }}>· {p.candidats.length} candidature(s){p.dateDemande ? ` · demande du ${new Date(p.dateDemande).toLocaleDateString("fr-FR")}` : ""}</span></span>
                              {[f.annees[k] - 1, f.annees[k], f.annees[k] + 1].map((a) => (
                                <button key={a} onClick={() => maj(i, { annees: f.annees.map((x, n) => (n === k ? a : x)) })} style={{ fontSize: 12, fontWeight: a === f.annees[k] ? 700 : 400, background: a === f.annees[k] ? "var(--color-vert-fonce)" : "white", color: a === f.annees[k] ? "white" : undefined }}>{a}</button>
                              ))}
                            </div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <button onClick={importer} disabled={enCours || !feuilles.some((f) => f.garder)} className="bouton-principal" style={{ marginTop: 12 }}>Importer les feuilles cochées</button>
        </>
      )}
    </div>
  );
}
