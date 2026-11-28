# voucher-qr-hash

## Objective
Print the SUNAT QR and hash on the 80 mm ticket, and show every audit action the backend records with a readable Spanish label.

## Problem
- The ticket prints no QR and no hash; SUNAT requires both on the printed representation. The contract (`Voucher`, `CreditNote`) has no field for them.
- The backend (`digi-hme-api`) records audit actions and entities the front does not know: `marca_manual`, `trabajador_creado`, `trabajador_editado`, entities `asistencia`, `trabajador`. They show as raw text in `/auditoria`.

## Decisions (parent, default unless the user objects)
- Contract: `ElectronicState` gains `hash: string | null` and `qr: string | null` (both null until the provider accepts the document). Applies to `Voucher` and `CreditNote`.
- `hash` = DigestValue of the signed XML (base64). `qr` = the text to encode, SUNAT format: `RUC|tipo|serie|numero|IGV|total|fecha|tipoDocCliente|docCliente|` (tipo 01 factura, 03 boleta, 07 nota de credito; client doc type 6 RUC, 1 DNI, `-` none).
- The front draws the QR itself (own encoder in `src/lib/qr/`, no dependency), consistent with the own Excel and charts.
- The ticket prints hash and QR only when present; it never invents them. The mock simulates a provider and fills demo values.
- Audit labels: add the three actions and two entities to front types/labels/docs/mock rules. Platform-operator actions (`change_plan`, `extend_trial`, `suspend`, `reactivate`) live in the platform log, not in the botica audit: out of scope.

## Constraints
- No new dependencies. Conventional commits, no AI attribution. Push and merge only with the user.
- Money/dates rules unchanged. Never DNI, client names, PIN in audit.
- Checks: `npm run typecheck`, `npm test` (front); backend typecheck, unit and e2e. TDD: not configured (source: none); tests are written alongside the behavior, runner Vitest (front) / Jest (backend).
- Planning heuristic: about 400 authored changed lines per task (advisory only).

## Tasks
- [x] T1 Contract: `hash`/`qr` in `docs/API.md`, `types.ts`, `http.ts` passthrough, mock (`client.ts`, bump `VERSION`), tests. Route: delegated writer (front). Evidence: typecheck clean, 516 tests pass (57 files); commit feat(vouchers) T1 on this branch.
- [x] T2 QR encoder: `src/lib/qr/` (byte mode, error correction M, versions as needed), SVG output, tests (Reed-Solomon, format bits, structure). Route: delegated writer (front). Evidence: typecheck clean, 549 tests pass (60 files); also decoded 24 generated symbols with zxing-cpp and matched segno matrices (outside repo).
- [x] T3 Ticket: print `hash` and QR for sale and credit-note tickets, `@media print` sizing in `globals.css`. Route: delegated writer (front). Evidence: typecheck clean, 552 tests pass (61 files); vitest esbuild jsx automatic added so component tests can render.
- [x] T4 Audit labels: `AuditAction`/`AuditEntity`, `ACTION_GROUPS`, `ENTITY_LABEL`, mock rules in `mock/audit.ts` for manual marks and workers, `docs/API.md`, tests. Route: delegated writer (front). Evidence: typecheck clean, 558 tests pass (61 files).
- [x] T5 Backend (`digi-hme-api`): `hash`/`qr` on voucher and credit-note DTOs, billing adapter returns them (fake provider generates), QR built per SUNAT format, tests. Route: delegated writer (backend repo). Evidence: backend commit `a583358` on `feat/voucher-qr-hash` (not pushed); writer ran 399 unit and 508 e2e green, migration `20261128120000_document_hash`; parent re-ran typecheck and the 10 QR unit tests.

## Progress
- Front: branch `feat/voucher-qr-hash` from `master`, commits `5336e66`, `4788576`, `b8b1108`, `fbf314e`; parent re-ran typecheck and 558 tests green.
- Browser check (parent, 2026-11-28, mock): accepted boleta B001-003124 shows the QR and `Hash:` in the ticket preview; the QR matrix extracted from the DOM decodes (zxing-cpp) to `20609876543|03|B001|003124|2.44|16.00|2026-11-28|-|-|`, matching the voucher. Pending voucher prints no QR and no hash. `/auditoria` filters list the new group and the entities Asistencia and Trabajador.
- Front and backend QR helpers produce the same format (read side by side), including `-|-|` without a client document.
- Not verified: real 80 mm thermal printing (at 32 mm a v4-v5 symbol is not a whole number of dots per module and may blur), a real provider, the full e2e suite re-run by the parent.

## Next step
User decides: push both branches and open PRs (front on top of master; backend on top of its master). Open points for the user: which invoicing provider; client document type derived from length (CE counts as no document); botica without RUC gives `qr: null`.
