import test from "node:test";
import assert from "node:assert/strict";
import {
  findConflicts, isPublishable, parseCsv, parsePrice, toBatchRow, validateRows,
} from "../prisma/batch-import-lib";

const HEADER =
  "site,identificator,medic,specialitate_oficiala,clinica,localitate,judet,adresa,servicii,telefon,link_programare,pret,data_verificarii,surse,stare,motiv,foto_url,foto_credit,foto_drepturi,registru_confirmat,registru_referinta,titlu,baza_validare";

function row(overrides: Record<string, string> = {}) {
  const base: Record<string, string> = {
    site: "proctologi.ro",
    identificator: "dr-test-proctologie-iasi",
    medic: "Dr. Test Exemplu",
    specialitate_oficiala: "Chirurgie generală",
    clinica: "Clinica Test",
    localitate: "Iași",
    judet: "Iași",
    adresa: "Str. Test nr. 1, Iași",
    servicii: "Proctologie; hemoroizi",
    telefon: "0232000000",
    link_programare: "https://example.ro/programare",
    pret: "",
    data_verificarii: "2026-12-29",
    surse: "https://example.ro/medic",
    stare: "Necesită aprobare",
    motiv: "Registrul Medicilor de confirmat",
    foto_url: "",
    foto_credit: "",
    foto_drepturi: "",
    registru_confirmat: "",
    registru_referinta: "",
    titlu: "",
    baza_validare: "",
    ...overrides,
  };
  const csv = HEADER + "\n" + HEADER.split(",").map((h) => {
    const v = base[h] ?? "";
    return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(",");
  return toBatchRow(parseCsv(csv)[0]);
}

test("CSV cu ghilimele și diacritice se parsează corect", () => {
  const r = row({ adresa: "Str. Test, nr. 1, Iași" });
  assert.equal(r.address, "Str. Test, nr. 1, Iași");
  assert.equal(r.city, "Iași");
  assert.deepEqual(r.services, ["Proctologie", "hemoroizi"]);
});

test("Necesită aprobare + registru neconfirmat = nepublicabil", () => {
  const r = row();
  assert.equal(isPublishable(r, validateRows([r])), false);
});

test("Validată fără registru confirmat rămâne nepublicabilă, cu avertisment de aprobare", () => {
  const r = row({ stare: "Validată" });
  const issues = validateRows([r]);
  assert.equal(isPublishable(r, issues), false);
  assert.ok(issues.some((i) => i.level === "approval" && /Registrul Medicilor/.test(i.message)));
});

test("Validată + registru confirmat explicit = publicabil", () => {
  const r = row({ stare: "Validată", registru_confirmat: "da", registru_referinta: "CMR-123" });
  assert.equal(isPublishable(r, validateRows([r])), true);
});

test("„de confirmat” în specialitate anulează confirmarea declarată", () => {
  const r = row({
    stare: "Validată", registru_confirmat: "da",
    specialitate_oficiala: "Chirurgie generală — de confirmat în Registrul Medicilor",
  });
  assert.equal(r.registryConfirmed, false);
  assert.equal(isPublishable(r, validateRows([r])), false);
});

test("chirurgia generală singură, fără proctologie explicită, e eroare", () => {
  const r = row({ servicii: "Chirurgie generală; chirurgie abdominală" });
  assert.ok(validateRows([r]).some((i) => i.level === "error"));
});

test("prețul oficial se parsează cu serviciu, sumă și monedă", () => {
  assert.deepEqual(parsePrice("Consultație chirurgie generală: 495 lei (verificat 2026-12-29)"), {
    service: "Consultație chirurgie generală", amount: 495, currency: "RON",
  });
  assert.equal(parsePrice("la cerere"), null);
  assert.equal(parsePrice(""), null);
});

test("foto fără drepturi clare cere aprobare și nu se publică", () => {
  const r = row({ foto_url: "https://example.ro/foto.jpg" });
  assert.ok(validateRows([r]).some((i) => i.level === "approval" && /foto/.test(i.message)));
});

test("conflicte: slug cu alt nume, nume sub alt slug, REJECTED; reluarea identică e OK", () => {
  const r = row();
  assert.equal(findConflicts([r], [{ slug: r.slug, name: r.name, isPublished: true, verification: "VERIFIED" }]).length, 0);
  assert.ok(findConflicts([r], [{ slug: r.slug, name: "Dr. Alt Medic", isPublished: false, verification: "PENDING" }]).length > 0);
  assert.ok(findConflicts([r], [{ slug: "alt-slug", name: r.name, isPublished: true, verification: "VERIFIED" }]).length > 0);
  assert.ok(findConflicts([r], [{ slug: r.slug, name: r.name, isPublished: false, verification: "REJECTED" }]).length > 0);
});

test("slug duplicat în lot e eroare", () => {
  const issues = validateRows([row(), row({ medic: "Dr. Alt Exemplu" })]);
  assert.ok(issues.some((i) => i.level === "error" && /duplicat/.test(i.message)));
});

test("Validată cu baza de aprobare pe declarația clinicii = publicabil, registru rămâne neconfirmat", () => {
  const r = row({ stare: "Validată", baza_validare: "clinica_aprobata_mihai_2026-12-29" });
  assert.equal(r.registryConfirmed, false);
  assert.equal(isPublishable(r, validateRows([r])), true);
});

test("Necesită aprobare nu se publică nici cu baza de aprobare", () => {
  const r = row({ stare: "Necesită aprobare", baza_validare: "clinica_aprobata_mihai_2026-12-29" });
  assert.equal(isPublishable(r, validateRows([r])), false);
});
