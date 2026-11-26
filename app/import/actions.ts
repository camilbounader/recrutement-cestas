"use server";
import { prisma } from "@/lib/prisma";
import { exigerConnexion } from "@/lib/garde";
import { revalidatePath } from "next/cache";
import { lireClasseur, analyserFeuilles, type PosteImport } from "@/lib/importExcel";

export type PosteApercu = Omit<PosteImport, "dateDemande"> & { dateDemande: string | null; anneeProposee: number };
export type FeuilleApercu = { nom: string; anneeFeuille: number | null; dejaImportee: boolean; postes: PosteApercu[] };

// Année proposée pour un poste : celle de la feuille (« RECRUTEMENT 2026 »), sinon celle de la demande
function anneeProposee(nomFeuille: string, p: PosteImport): number {
  const deFeuille = Number((nomFeuille.match(/20\d\d/) || [])[0]);
  if (deFeuille) return deFeuille;
  if (p.dateDemande) return p.dateDemande.getFullYear();
  const texte = [p.observations, p.motif].filter(Boolean).join(" ");
  // La dernière date écrite (« 03/10/2025 -> 16/3/26 » → 2026)
  const dates = Array.from(texte.matchAll(/\b\d{1,2}\/\d{1,2}\/(\d{2,4})\b/g));
  const m = dates[dates.length - 1];
  if (m) return m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  return new Date().getFullYear();
}

// 1) Lecture du fichier : renvoie tout le contenu, l'import se fait ensuite feuille par feuille
export async function analyserExcel(base64: string): Promise<FeuilleApercu[]> {
  await exigerConnexion();
  const feuilles = analyserFeuilles(await lireClasseur(base64), new Date().getFullYear());
  const dejaImportees = await prisma.poste.findMany({ where: { importeDe: { not: null } }, distinct: ["importeDe"], select: { importeDe: true } });
  const deja = new Set(dejaImportees.map((d) => d.importeDe));
  return feuilles.map((f) => ({
    nom: f.nom,
    anneeFeuille: Number((f.nom.match(/20\d\d/) || [])[0]) || null,
    dejaImportee: deja.has(f.nom),
    postes: f.postes.map((p) => ({ ...p, dateDemande: p.dateDemande ? p.dateDemande.toISOString() : null, anneeProposee: anneeProposee(f.nom, p) })),
  }));
}

// 2) Import d'UNE feuille (chaque poste avec son année). Une feuille déjà importée est remplacée.
// Tout est écrit en 3 requêtes pour rester rapide, même avec des centaines de candidatures.
export async function importerFeuille(nom: string, postes: (PosteApercu & { annee: number })[]) {
  await exigerConnexion();
  await prisma.poste.deleteMany({ where: { importeDe: nom } });
  const lignes = postes.map((p) => ({ ...p, id: crypto.randomUUID(), date: p.dateDemande ? new Date(p.dateDemande) : null }));
  await prisma.poste.createMany({
    data: lignes.map((p) => ({
      id: p.id,
      annee: p.annee,
      intitule: p.intitule,
      motif: p.motif,
      dateDemande: p.date,
      numeroOffre: p.numeroOffre,
      service: p.service,
      filiere: p.filiere,
      categorie: p.categorie,
      collectivite: p.collectivite,
      observations: p.observations,
      etat: p.candidats.some((x) => x.statut === "recrutee") ? "pourvu" : "archive",
      importeDe: nom,
    })),
  });
  const candidatures = lignes.flatMap((p) =>
    p.candidats.map((x) => ({
      nom: x.nom, prenom: x.prenom, sexe: x.sexe, departement: x.departement, ville: x.ville, email: x.email,
      statut: x.statut, dateEntretien: x.dateEntretien, observations: x.observations,
      annee: p.annee, posteId: p.id, origine: "directe", dateReception: p.date || new Date(p.annee, 0, 1),
    }))
  );
  if (candidatures.length) await prisma.candidature.createMany({ data: candidatures });
  revalidatePath("/");
  revalidatePath("/postes");
  return { nbPostes: lignes.length, nbCandidats: candidatures.length };
}
