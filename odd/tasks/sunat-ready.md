# sunat-ready

## Objective
Leave everything on our side ready so that connecting the real invoicing provider (OSE/PSE) is the only thing missing for SUNAT: a complete error-code contract and automatic retry of vouchers stuck in `pendiente`.

## Problem
- `docs/API.md` error table lacks codes the backend and the mock already emit (`CODIGO_EN_USO`, `CORREO_EN_USO`, `LIMITE_DEL_PLAN`, `LOCAL_NO_SE_PUEDE_CERRAR`, `LOCAL_INACTIVO`, `CUENTA_PROTEGIDA`, `SERIE_NO_AUTORIZADA`, `LOCAL_NO_EXISTE`, `CUENTA_NO_EXISTE`, `VENTA_VACIA`, `DEMASIADAS_SOLICITUDES`, `SERVICIO_NO_DISPONIBLE`, `PROVEEDOR_NO_DISPONIBLE`, ...). The backend and front must agree on code, HTTP status and meaning.
- A voucher or credit note left in `pendiente` (provider down or slow) is never sent again unless someone presses "Reenviar".

## Decisions (parent, default unless the user objects)
- T1 is documentation: `docs/API.md` becomes the single table of codes (code, HTTP status, when, front behavior). It lists what the backend really emits (read the backend source) plus what the mock emits; flag any mismatch of status between backend and mock instead of silently picking one. `docs/BACKEND.md` section 10 item 2 is marked resolved.
- T2 retry worker (backend `digi-hme-api`): no new dependency (no `@nestjs/schedule`); a service started on module init with a timer, off in tests unless enabled. Selects `pendiente` vouchers and credit notes that are due, claims them with `FOR UPDATE SKIP LOCKED` so several instances never send the same document twice, calls the same billing adapter path as the manual resend, increments `attempts`, stores the new SUNAT response. Backoff by attempt: 1, 5, 15, 60, 180 minutes; after 6 automatic attempts it stops and the document stays `pendiente` for manual resend (the front already warns about pending vouchers). A provider outage (`PROVEEDOR_NO_DISPONIBLE`) keeps it pending and counts as an attempt. A rejected answer becomes `rechazado` and is not retried. Config by env (`BILLING_RETRY_ENABLED`, `BILLING_RETRY_INTERVAL_SECONDS`), documented in `.env.example`.
- Automatic retries write no audit entry (there is no user); the manual resend keeps its audit entry. Say this in the docs.

## Constraints
- No new dependencies unless unavoidable (say why). Conventional commits, no AI attribution. Push and merge only with the user.
- Multi-tenant rules unchanged (`boticaId` on every row; the worker works across tenants but never mixes data).
- Checks: front `npm run typecheck` and `npm test`; backend typecheck, build, unit and e2e. TDD: not configured (source: none); tests alongside the behavior.
- Planning heuristic: about 400 authored changed lines per task (advisory only).

## Tasks
- [x] T1 Error-code table in `docs/API.md` (front repo, docs only). Route: delegated writer. Evidence: 46 codes with status, cause and front behavior; 4 mock/backend status differences listed (plus 2 backend-only rows); mock not aligned yet (follow-up); BACKEND.md section 10 item 2 resolved; typecheck and tests green.
- [x] T2 Backend retry worker for `pendiente` vouchers and credit notes (`digi-hme-api`). Route: delegated writer. Evidence: backend commit `ee908e4` on `feat/billing-retry-worker` (not pushed), migration `20261128130000_billing_retry` (`lastAttemptAt` + 2 partial indexes); parent re-ran typecheck, build, 410 unit and 530 e2e green.

## Progress
- Front branch `docs/api-error-codes` (commit `df966d2`, not pushed); backend branch `feat/billing-retry-worker` (commit `ee908e4`, not pushed). Both from `master`.
- Not verified: the real timer (tests call `runOnce()` and fake timers), a pending document in a second tenant (isolation rests on per-document `boticaId`), `prisma migrate diff` for drift (partial indexes live only in the SQL).
- Mock aligned with the backend on the 4 statuses (unknown product 404, unknown branch 404 LOCAL_NO_EXISTE, duplicate DNI/RUC 409 DOCUMENTO_DUPLICADO, write-off validates body before stock); kiosk and transfers keep 400 as in the backend. Tests in `src/lib/api/mock/statuses.test.ts`; branch `fix/mock-align-backend-statuses`.
- Open: dev default of the retry worker is ON (harmless with the fake provider); policy for provider errors other than `PROVEEDOR_NO_DISPONIBLE` when the real provider arrives.

## Next step
User decides: push both branches and open PRs; review the mock alignment branch.
