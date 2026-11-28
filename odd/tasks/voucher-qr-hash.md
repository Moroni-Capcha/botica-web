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
- [ ] T5 Backend (`digi-hme-api`): `hash`/`qr` on voucher and credit-note DTOs, billing adapter returns them (fake provider generates), QR built per SUNAT format, tests. Route: delegated writer (backend repo).

## Progress
- Branch `feat/voucher-qr-hash` from `master` (front). Backend branch to be created from its `master`.

## Next step
Delegate T1–T4 to one front writer and T5 to one backend writer.
