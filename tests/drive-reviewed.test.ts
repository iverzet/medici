import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate, authorized, type Batch } from "../prisma/import-drive-reviewed";

const original = JSON.parse(readFileSync(new URL("../prisma/drive-reviewed-20261228.json", import.meta.url), "utf8")) as Batch;
const copy = () => structuredClone(original);
test("reviewed batch passes offline and has only sourced professional fields", () => {
  assert.doesNotThrow(() => validate(original));
});
test("pending or conflicting rows and unlicensed photos are rejected", () => {
  for (const status of ["CANDIDAT", "CONFLICT", "VERIFICAT "]) {
    const b = copy(); Object.assign(b.entries[0], { status });
    assert.throws(() => validate(b));
  }
  const b = copy(); Object.assign(b.entries[0], { photoUrl: "https://example.org/photo.jpg" });
  assert.throws(() => validate(b));
});
test("a repeated doctor in another city is still a duplicate", () => {
  const b = copy(); const entry = structuredClone(b.entries[0]);
  entry.slug += "-second-location"; entry.location.city = "Cluj-Napoca";
  entry.name = `Prof. Dr. ${entry.name}`;
  b.entries.push(entry); assert.throws(() => validate(b));
});
test("unconfirmed address, unknown city, future date and active URLs fail closed", () => {
  for (const mutate of [
    (b: Batch) => { b.entries[0].location.address = ""; },
    (b: Batch) => { b.entries[0].location.address = "Adresă neconfirmată nr. 1"; },
    (b: Batch) => { b.entries[0].location.city = "Păuleștii Noi"; },
    (b: Batch) => { b.entries[0].collectedAt = "2026-12-29"; },
    (b: Batch) => { b.entries[0].sourceUrl = "javascript:alert(1)"; },
    (b: Batch) => { b.entries[0].addressSourceUrl = "https://user:pass@example.org/"; },
  ]) { const b = copy(); mutate(b); assert.throws(() => validate(b)); }
});
test("production needs manual main dispatch, exact repo, first attempt and pinned digest", () => {
  const env = { DATABASE_URL: "test-only-placeholder", ALLOW_PUBLIC_PROVIDER_IMPORT: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: original.repository, GITHUB_RUN_ATTEMPT: "1", CONFIRM_BATCH: original.id, CONFIRM_SHA256: "digest" };
  assert.equal(authorized(env, original, "digest"), true);
  for (const changes of [{ DATABASE_URL: "" }, { GITHUB_EVENT_NAME: "push" }, { GITHUB_REF: "refs/heads/preview" }, { GITHUB_REPOSITORY: "other/repo" }, { GITHUB_RUN_ATTEMPT: "2" }, { VERCEL: "1" }, { CONFIRM_SHA256: "wrong" }])
    assert.equal(authorized({ ...env, ...changes }, original, "digest"), false);
});
