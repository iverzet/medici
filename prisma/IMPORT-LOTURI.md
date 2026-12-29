# Import pe loturi — proctologi.ro (generalizat, 2026-12-29)

Înlocuiește nevoia de loturi fixe (ex. lotul de 22 rămâne valabil separat).
Site-ul funcționează independent după publicare; niciun pas nu depinde de AI.

## Model de date (migrația `20261229_practices_proposals_photo_rights`, aditivă)
- `Provider` = Medic sau Clinică; `title`, `officialSpecialty` (Registrul
  Medicilor, distinct de eticheta „Proctologie”), credit/licență/sursă foto +
  `photoRightsStatus`. Foto se afișează doar cu drepturi clare + credit complet
  sub fotografie; altfel fără foto.
- `Location`: `county`, `bookingUrl`, `clinicId`, `isActive`.
- `Practice` = medic + locație (+ clinică): telefon, programare, stare;
  `PracticeService`: servicii/prețuri per practică, preț exact sau interval,
  cu `priceSourceUrl` + `priceVerifiedAt`.
- `Proposal`: propunere per câmp (lot, cheie, câmp, valoare propusă/veche,
  sursă, data verificării, stare, motiv, istoric JSON).
  Stări: `TO_VERIFY` De verificat · `VALIDATED` Validată ·
  `NEEDS_APPROVAL` Necesită aprobare · `PUBLISHED` Publicată · `REJECTED` Respinsă.
- Backfill în migrație: practici din medic+locație existente, servicii copiate.
  Nimic șters. Fotografiile vechi rămân `UNCONFIRMED` și nu se mai afișează
  până la drepturi + credit.

## Format lot (CSV în `prisma/batches/`)
Coloanele propunerilor: `site,identificator,medic,specialitate_oficiala,
clinica,localitate,judet,adresa,servicii,telefon,link_programare,pret,
data_verificarii,surse,stare,motiv,foto_url,foto_credit` plus opționale
`foto_drepturi` (FREE_LICENSE/WRITTEN_PERMISSION/OWN), `registru_confirmat`
(da, doar după verificare nominală în Registrul Medicilor),
`registru_referinta`, `titlu`.

Reguli de validare (offline, înainte de orice scriere):
- servicii cu proctologie/chirurgie colorectală explicită; chirurgia
  generală singură nu ajunge;
- surse oficiale https, adresă cu număr, localitate + județ, dată verificare;
- preț doar format „Serviciu: 495 lei”, cu sursă oficială + dată;
- foto doar cu drepturi clare + credit, altfel fără foto;
- publicabil = stare `Validată` + `registru_confirmat=da` (textul
  „de confirmat” anulează confirmarea). Restul = propuneri nepublicate.

## Rulare
1. `--check` offline: `npm run db:import-batch:check -- --file prisma/batches/<lot>.csv --batch <id>`
2. Publicare: GitHub Actions → „Import lot medici (generalizat)” → fișier lot,
   id lot, confirmare `PUBLICA-LOT`. Workflow-ul: validează, aplică migrațiile
   aditive, scrie backup JSON (artifact, 90 zile), importă într-o tranzacție
   serializabilă, verifică URL-urile publicate (HTTP 200, nume, canonical,
   credit foto, sitemap).
3. Secretul `DATABASE_URL` se adaugă de proprietar în
   Settings → Secrets and variables → Actions. Fără el, workflow-ul se oprește
   fără scrieri. Valoarea nu se pune niciodată în chat/formulare.
4. Idempotent: reluarea aceluiași lot nu dublează (upsert slug, practică unică,
   Proposal unic). Conflicte (slug cu alt nume, nume sub alt slug, REJECTED)
   opresc tot lotul și cer aprobare separată. Nicio ștergere automată.
5. Eșec = tranzacție anulată integral. Rollback: același workflow cu
   confirmarea `ROLLBACK` dezpublică profilurile lotului (datele rămân).

## Lot probă 2026-12-29
`prisma/batches/lot-2026-12-29-proba.csv` — 5 fișe, toate „Necesită aprobare”,
fără foto, Registrul Medicilor de confirmat nominal. La import devin doar
propuneri nepublicate până la confirmarea în registru + starea „Validată”.
