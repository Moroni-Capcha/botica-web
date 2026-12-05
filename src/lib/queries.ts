"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, platformApi } from "@/lib/api";
import { effectiveStatus, hasModule, isReadOnly, limaDay } from "@/lib/domain/account";
import type { SetupStep, ClockRequest, ContactRequest, CustomerInput, ManualMarkRequest, WorkerInput } from "@/lib/api";
import type { CreditNote, CreditNoteRequest, Voucher, VoidRequest } from "@/lib/api";
import type { BranchId, CashCloseRequest, CashMovementRequest, Lot, Product, ProductInput, PurchaseRequest, SaleRequest, Supplier, SupplierInput, Transfer, TransferAskRequest, TransferSendRequest, WriteOffRequest } from "@/lib/api";
import type { AuditQuery, ChangePasswordInput, CreateTenantInput, PaymentInput, TenantAction, TenantsQuery } from "@/lib/api";
import type { BillingSettingsRequest } from "@/lib/api";
import type { NewCustomer, AccountInput, BranchCreateInput, BranchInput, Pharmacy, RulesInput, PublicConfig } from "@/lib/api";

export const qk = {
  config: ["config"] as const,
  account: ["account"] as const,
  accountPayments: (page: number) => ["account-payments", page] as const,
  paymentInfo: ["payment-info"] as const,
  plans: ["plans"] as const,
  signupStatus: ["signup-status"] as const,
  setup: ["setup"] as const,
  billing: ["billing-settings"] as const,
  staff: ["staff"] as const,
  products: ["products"] as const,
  lots: (b: BranchId) => ["lots", b] as const,
  branchStock: ["branch-stock"] as const,
  cash: (b: BranchId) => ["cash", b] as const,
  cashSummary: (b: BranchId) => ["cash-summary", b] as const,
  closings: (b: BranchId | null, days: number) => ["closings", b, days] as const,
  customers: (q: string) => ["customers", q] as const,
  velocity: (days: number) => ["velocity", days] as const,
  suppliers: ["suppliers"] as const,
  kiosk: (b: BranchId) => ["kiosk", b] as const,
  workers: ["workers"] as const,
  dashboard: (days: number) => ["dashboard", days] as const,
  customersAll: ["customers-all"] as const,
  /** Cuelga de `customersAll`: lo que refresca la cartera completa refresca también sus páginas. */
  customersPage: (q: string, page: number, pageSize: number) => ["customers-all", "page", q, page, pageSize] as const,
  salesReport: (from: string, to: string, branchId: BranchId | null) => ["sales-report", from, to, branchId] as const,
  refills: ["refills"] as const,
  accounts: ["accounts"] as const,
  branchSeries: ["branch-series"] as const,
  customerPurchases: (id: number) => ["customer-purchases", id] as const,
  marks: (from: string, to: string) => ["marks", from, to] as const,
  transfers: (days: number) => ["transfers", days] as const,
  purchases: (branchId: BranchId | null, days: number) => ["purchases", branchId, days] as const,
  kardex: (productId: number, branchId: BranchId | null, days: number, page?: number, pageSize?: number) => ["kardex", productId, branchId, days, page ?? null, pageSize ?? null] as const,
  vouchers: (from: string, to: string, branchId: BranchId | null) => ["vouchers", from, to, branchId] as const,
  creditNotes: (from: string, to: string, branchId: BranchId | null) => ["credit-notes", from, to, branchId] as const,
  platformMetrics: ["platform-metrics"] as const,
  tenant: (code: string) => ["platform-tenant", code] as const,
  tenantPayments: (code: string, page: number) => ["platform-payments", code, page] as const,
  tenants: (q: TenantsQuery) => ["platform-tenants", q.q ?? "", q.status ?? null, q.page ?? 1, q.pageSize ?? null] as const,
  audit: (q: AuditQuery) => ["audit", q.from, q.to, q.userId ?? null, q.action ?? null, q.entity ?? null, q.page ?? 1, q.pageSize ?? null] as const,
};

export const useConfig = (enabled = true) => useQuery({ queryKey: qk.config, queryFn: api.getPublicConfig, staleTime: 10 * 60_000, enabled });
export const useStaff = (enabled = true) => useQuery({ queryKey: qk.staff, queryFn: api.listStaff, staleTime: 60_000, enabled });

/** Estado de la cuenta y módulos del plan. Se vuelve a leer al volver a la pestaña. Solo con sesión iniciada. */
export const useAccount = (enabled = true) => useQuery({ queryKey: qk.account, queryFn: api.getAccount, staleTime: 60_000, refetchOnWindowFocus: true, enabled });

/** Pagos de la suscripción de la botica (solo administrador), del más reciente al más antiguo, por páginas. */
export const useAccountPayments = (page = 1, enabled = true) =>
  useQuery({ queryKey: qk.accountPayments(page), queryFn: () => api.listAccountPayments({ page }), staleTime: 30_000, placeholderData: (prev) => prev, enabled });

/** Cómo pagar el plan (lo configura Digi!HME en el servidor). Solo administrador. */
export const usePaymentInfo = (enabled = true) => useQuery({ queryKey: qk.paymentInfo, queryFn: api.getPaymentInfo, staleTime: 5 * 60_000, enabled });

/** ¿El plan incluye el módulo? Mientras la cuenta no llega se asume que sí (como el menú). `known` dice si ya llegó. */
export function usePlanModule(id: string): { included: boolean; known: boolean } {
  const modules = useAccount().data?.modules;
  return { included: hasModule(modules, id), known: modules !== undefined };
}

/** Si el registro público está abierto. Sin reintentos: si falla, la pantalla lo toma como abierto y el servidor decide. */
export const useSignupStatus = () => useQuery({ queryKey: qk.signupStatus, queryFn: api.getSignupStatus, staleTime: 60_000, retry: false });

/** Planes que se pueden contratar (público: no necesita sesión). */
export const usePlans = () => useQuery({ queryKey: qk.plans, queryFn: api.listPlans, staleTime: 10 * 60_000 });

/** Pasos de la primera configuración ya hechos. Solo para el administrador. */
export const useSetup = (enabled = true) => useQuery({ queryKey: qk.setup, queryFn: api.getSetup, staleTime: 30_000, enabled });

export function useCompleteSetupStep() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (step: SetupStep) => api.completeSetupStep(step), onSuccess: (setup) => qc.setQueryData(qk.setup, setup) });
}

/** Estado de la facturación electrónica de la botica. Solo para el administrador; nunca trae secretos. */
export const useBillingSettings = (enabled = true) => useQuery({ queryKey: qk.billing, queryFn: api.getBillingSettings, staleTime: 30_000, enabled });

/** Guarda la facturación. Los secretos viajan solo en la petición: no entran a la caché ni a ninguna clave de consulta. */
export function useUpdateBillingSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: BillingSettingsRequest) => api.updateBillingSettings(input),
    onSuccess: (billing) => {
      qc.setQueryData(qk.billing, billing);
      void qc.invalidateQueries({ queryKey: qk.setup });
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    },
  });
}

/** false cuando la cuenta está suspendida (solo lectura). Mientras no se sabe el estado, se permite escribir. */
export function useWritable(): boolean {
  const { data } = useAccount();
  return !(data && isReadOnly(effectiveStatus(data, limaDay(Date.now()))));
}
export const useProducts = () => useQuery({ queryKey: qk.products, queryFn: api.listProducts, staleTime: 5 * 60_000 });
export const useLots = (branchId: BranchId) => useQuery({ queryKey: qk.lots(branchId), queryFn: () => api.listLots(branchId), staleTime: 30_000 });
export const useBranchStock = () => useQuery({ queryKey: qk.branchStock, queryFn: api.listBranchStock, staleTime: 60_000 });
export const useVelocity = (days = 30) => useQuery({ queryKey: qk.velocity(days), queryFn: () => api.listVelocity(days), staleTime: 5 * 60_000 });
/** Sin `page`, todos los movimientos del periodo. Con `page`, solo esa página (más el total y las cifras del periodo). */
export const useKardex = (productId: number, branchId: BranchId | null, days = 30, page?: number, pageSize?: number) =>
  useQuery({
    queryKey: qk.kardex(productId, branchId, days, page, pageSize),
    queryFn: () => api.getKardex(productId, { branchId: branchId ?? undefined, days, page, pageSize }),
    staleTime: 30_000,
    placeholderData: page ? (prev) => prev : undefined,
  });
export const useTransfers = (days: number, enabled = true) => useQuery({ queryKey: qk.transfers(days), queryFn: () => api.listTransfers(days), staleTime: 20_000, refetchInterval: 60_000, enabled });
export const useCashSummary = (branchId: BranchId) => useQuery({ queryKey: qk.cashSummary(branchId), queryFn: () => api.getCashSummary(branchId), refetchInterval: 60_000 });
export const useCashClosings = (branchId: BranchId | null, days: number) =>
  useQuery({ queryKey: qk.closings(branchId, days), queryFn: () => api.listCashClosings({ branchId: branchId ?? undefined, days }), staleTime: 30_000 });
export const useKioskWorkers = (branchId: BranchId, enabled = true) => useQuery({ queryKey: qk.kiosk(branchId), queryFn: () => api.listKioskWorkers(branchId), enabled, staleTime: 10_000 });
export const useWorkers = (enabled = true) => useQuery({ queryKey: qk.workers, queryFn: api.listWorkers, staleTime: 60_000, enabled });
export const useMarks = (from: string, to: string, enabled = true) => useQuery({ queryKey: qk.marks(from, to), queryFn: () => api.listMarks({ from, to }), staleTime: 20_000, refetchInterval: 60_000, enabled });
export const useDashboard = (days: number) => useQuery({ queryKey: qk.dashboard(days), queryFn: () => api.getDashboard(days), staleTime: 30_000, refetchInterval: 60_000 });
export const useSalesReport = (from: string, to: string, branchId: BranchId | null, enabled = true) =>
  useQuery({ queryKey: qk.salesReport(from, to, branchId), queryFn: () => api.getSalesReport({ from, to, branchId: branchId ?? undefined }), staleTime: 60_000, enabled, placeholderData: (prev) => prev });
export const useCustomers = () => useQuery({ queryKey: qk.customersAll, queryFn: api.listCustomers, staleTime: 30_000 });
/** Una página de la cartera, con la búsqueda hecha en el servidor. Mientras llega la siguiente se sigue mostrando la anterior. */
export const useCustomersPage = (q: string, page: number, pageSize: number, enabled = true) =>
  useQuery({ queryKey: qk.customersPage(q, page, pageSize), queryFn: () => api.listCustomersPage({ q, page, pageSize }), staleTime: 30_000, enabled, placeholderData: (prev) => prev });
export const useRefills = () => useQuery({ queryKey: qk.refills, queryFn: api.listRefills, staleTime: 30_000 });
export const useCustomerPurchases = (id: number | null) => useQuery({ queryKey: qk.customerPurchases(id ?? 0), queryFn: () => api.listCustomerPurchases(id!), enabled: id !== null, staleTime: 30_000 });
export const useSuppliers = () => useQuery({ queryKey: qk.suppliers, queryFn: api.listSuppliers, staleTime: 5 * 60_000 });
export const usePurchases = (branchId: BranchId | null, days: number) =>
  useQuery({ queryKey: qk.purchases(branchId, days), queryFn: () => api.listPurchases({ branchId: branchId ?? undefined, days }), staleTime: 30_000 });
export const useCash = (branchId: BranchId, enabled = true) => useQuery({ queryKey: qk.cash(branchId), queryFn: () => api.getCashSession(branchId), enabled });
export const useCustomerSearch = (q: string, enabled: boolean) =>
  useQuery({ queryKey: qk.customers(q), queryFn: () => api.searchCustomers(q), enabled, staleTime: 30_000 });

/** Refresca lo que cambia una venta: lotes, stock, kardex, caja, panel y compras del cliente. */
export function invalidateAfterSale(qc: QueryClient, branchId: BranchId, customerId?: number | null) {
  void qc.invalidateQueries({ queryKey: qk.lots(branchId) });
  void qc.invalidateQueries({ queryKey: qk.branchStock });
  void qc.invalidateQueries({ queryKey: ["velocity"] });
  void qc.invalidateQueries({ queryKey: ["kardex"] });
  void qc.invalidateQueries({ queryKey: qk.cashSummary(branchId) });
  void qc.invalidateQueries({ queryKey: ["dashboard"] });
  if (customerId) for (const key of [qk.customersAll, qk.refills, qk.customerPurchases(customerId)]) void qc.invalidateQueries({ queryKey: key });
}

export function useCreateSale() {
  const qc = useQueryClient();
  return useMutation({
    // 'always': sin internet la mutación no debe quedar en pausa; el punto de venta decide guardar la venta en la cola.
    networkMode: "always",
    mutationFn: (req: SaleRequest) => api.createSale(req),
    onSuccess: (sale) => invalidateAfterSale(qc, sale.branchId, sale.customerId),
  });
}

/** Crea o edita un producto y actualiza el catálogo en la caché. */
export function useSaveProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: ProductInput }) => (id ? api.updateProduct(id, input) : api.createProduct(input)),
    onSuccess: (p) =>
      qc.setQueryData<Product[]>(qk.products, (old) => (old ? (old.some((x) => x.id === p.id) ? old.map((x) => (x.id === p.id ? p : x)) : [...old, p]) : old)),
  });
}

/** Reemplaza en la caché los lotes que devolvió el servidor, sin volver a pedir toda la lista. */
function patchLots(qc: ReturnType<typeof useQueryClient>, updated: Lot[]) {
  const byBranch = new Map<BranchId, Lot[]>();
  for (const l of updated) byBranch.set(l.branchId, [...(byBranch.get(l.branchId) ?? []), l]);
  for (const [branchId, list] of byBranch) {
    const ids = new Map(list.map((l) => [l.id, l]));
    qc.setQueryData<Lot[]>(qk.lots(branchId), (old) => old?.map((l) => ids.get(l.id) ?? l).filter((l) => l.qty > 0));
  }
}

export function useSetLotDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ branchId, lotIds, discount }: { branchId: BranchId; lotIds: number[]; discount: number }) => api.setLotDiscount(branchId, lotIds, discount),
    onSuccess: (lots) => patchLots(qc, lots),
  });
}

export function useWriteOffLot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ lotId, input }: { lotId: number; input: WriteOffRequest }) => api.writeOffLot(lotId, input),
    onSuccess: (lot) => {
      patchLots(qc, [lot]);
      void qc.invalidateQueries({ queryKey: qk.branchStock });
      void qc.invalidateQueries({ queryKey: ["kardex"] });
    },
  });
}

export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: NewCustomer) => api.createCustomer(c),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["customers"] });
      void qc.invalidateQueries({ queryKey: qk.customersAll });
    },
  });
}

export function useOpenCash(branchId: BranchId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (amount: number) => api.openCash(branchId, amount),
    onSuccess: (s) => {
      qc.setQueryData(qk.cash(branchId), s);
      void qc.invalidateQueries({ queryKey: qk.cashSummary(branchId) });
    },
  });
}

export function useSaveSupplier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: SupplierInput }) => (id ? api.updateSupplier(id, input) : api.createSupplier(input)),
    onSuccess: (sup) => {
      qc.setQueryData<Supplier[]>(qk.suppliers, (old) => (old ? (old.some((x) => x.id === sup.id) ? old.map((x) => (x.id === sup.id ? sup : x)) : [...old, sup]) : old));
      void qc.invalidateQueries({ queryKey: ["purchases"] });
    },
  });
}

/** Registra un ingreso: refresca lotes, stock, kardex, compras y el catálogo (el costo cambia con la última compra). */
export function useCreatePurchase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: PurchaseRequest) => api.createPurchase(req),
    onSuccess: (p) => {
      for (const key of [qk.lots(p.branchId), qk.branchStock, qk.products, ["kardex"], ["purchases"]]) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** Acciones de traslado: cualquiera cambia el stock de ambos locales, así que se refresca todo lo relacionado. */
export function useTransferAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { kind: "send"; input: TransferSendRequest } | { kind: "ask"; input: TransferAskRequest } | { kind: "dispatch" | "receive"; id: number } | { kind: "cancel"; id: number; reason: string }): Promise<Transfer> => {
      switch (a.kind) {
        case "send":
          return api.sendTransfer(a.input);
        case "ask":
          return api.askTransfer(a.input);
        case "dispatch":
          return api.dispatchTransfer(a.id);
        case "receive":
          return api.receiveTransfer(a.id);
        case "cancel":
          return api.cancelTransfer(a.id, a.reason);
      }
    },
    onSuccess: (t) => {
      for (const key of [qk.lots(t.fromBranchId), qk.lots(t.toBranchId), qk.branchStock, ["kardex"], ["transfers"]]) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export function useAddCashMovement(branchId: BranchId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CashMovementRequest) => api.addCashMovement(branchId, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.cashSummary(branchId) }),
  });
}

export function useCloseCash(branchId: BranchId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CashCloseRequest) => api.closeCash(branchId, input),
    onSuccess: () => {
      for (const key of [qk.cash(branchId), qk.cashSummary(branchId), ["closings"]]) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export function useClock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ClockRequest) => api.clock(input),
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: qk.kiosk(m.branchId) });
      void qc.invalidateQueries({ queryKey: ["marks"] });
    },
  });
}

export function useManualMark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ManualMarkRequest) => api.addManualMark(input),
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: ["marks"] });
      void qc.invalidateQueries({ queryKey: qk.kiosk(m.branchId) });
    },
  });
}

export function useSaveWorker() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: WorkerInput }) => (id ? api.updateWorker(id, input) : api.createWorker(input)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.workers });
      void qc.invalidateQueries({ queryKey: ["kiosk"] });
    },
  });
}

export function useSaveCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: number; input: CustomerInput }) =>
      id ? api.updateCustomer(id, input) : api.createCustomer(input).then((c) => (input.treatments.length || input.notes ? api.updateCustomer(c.id, input) : c)),
    onSuccess: () => {
      for (const key of [qk.customersAll, qk.refills, ["customers"]]) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export function useLogContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ customerId, input }: { customerId: number; input: ContactRequest }) => api.logContact(customerId, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.refills }),
  });
}

/* ------------------------------ Comprobantes (SUNAT) ------------------------------ */

/** `pollMs`: cada cuánto se refresca solo. La pantalla de comprobantes usa 1 minuto; el aviso del menú, que está en todas las pantallas, uno mucho más largo. */
export const useVouchers = (from: string, to: string, branchId: BranchId | null, enabled = true, pollMs = 60_000) =>
  useQuery({ queryKey: qk.vouchers(from, to, branchId), queryFn: () => api.listVouchers({ from, to, branchId: branchId ?? undefined }), staleTime: Math.min(20_000, pollMs), refetchInterval: pollMs, enabled, placeholderData: (prev) => prev });
export const useCreditNotes = (from: string, to: string, branchId: BranchId | null, enabled = true) =>
  useQuery({ queryKey: qk.creditNotes(from, to, branchId), queryFn: () => api.listCreditNotes({ from, to, branchId: branchId ?? undefined }), staleTime: 20_000, refetchInterval: 60_000, enabled, placeholderData: (prev) => prev });

/** Reenviar solo cambia el estado ante SUNAT. */
export function useResendVoucher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { kind: "voucher" | "note"; id: string }): Promise<Voucher | CreditNote> => (a.kind === "voucher" ? api.resendVoucher(a.id) : api.resendCreditNote(a.id)),
    onSuccess: () => {
      for (const key of [["vouchers"], ["credit-notes"]]) void qc.invalidateQueries({ queryKey: key });
    },
  });
}

/** Anular o emitir una nota puede devolver mercadería al stock y quita ventas de la caja, el panel y los reportes: se refresca todo eso. */
function useRefreshAfterVoucherChange() {
  const qc = useQueryClient();
  return (branchId: BranchId) => {
    for (const key of [["vouchers"], ["credit-notes"], qk.lots(branchId), qk.branchStock, ["kardex"], ["velocity"], qk.cashSummary(branchId), ["dashboard"], ["sales-report"], qk.customersAll, qk.refills, ["customer-purchases"]])
      void qc.invalidateQueries({ queryKey: key });
  };
}

export function useVoidVoucher() {
  const refresh = useRefreshAfterVoucherChange();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: VoidRequest }) => api.voidVoucher(id, input), onSuccess: (v) => refresh(v.branchId) });
}

export function useCreateCreditNote() {
  const refresh = useRefreshAfterVoucherChange();
  return useMutation({ mutationFn: ({ voucherId, input }: { voucherId: string; input: CreditNoteRequest }) => api.createCreditNote(voucherId, input), onSuccess: (n) => refresh(n.branchId) });
}

/* ------------------------------ Ajustes ------------------------------ */

export const useAccounts = () => useQuery({ queryKey: qk.accounts, queryFn: api.listAccounts, staleTime: 60_000 });
export const useBranchSeries = () => useQuery({ queryKey: qk.branchSeries, queryFn: api.listBranchSeries, staleTime: 30_000 });

/** Los ajustes viven en la configuración pública: se actualiza la caché al instante y se vuelve a leer. */
function useConfigPatch() {
  const qc = useQueryClient();
  return (patch: (c: PublicConfig) => PublicConfig) => {
    qc.setQueryData<PublicConfig>(qk.config, (old) => (old ? patch(old) : old));
    void qc.invalidateQueries({ queryKey: qk.config });
  };
}

export function useUpdatePharmacy() {
  const patch = useConfigPatch();
  return useMutation({ mutationFn: (input: Pharmacy) => api.updatePharmacy(input), onSuccess: (pharmacy) => patch((c) => ({ ...c, pharmacy })) });
}

export function useUpdateBranch() {
  const patch = useConfigPatch();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: BranchId; input: BranchInput }) => api.updateBranch(id, input),
    onSuccess: (b) => {
      patch((c) => ({ ...c, branches: c.branches.map((x) => (x.id === b.id ? b : x)), closedBranches: c.closedBranches.map((x) => (x.id === b.id ? b : x)) }));
      void qc.invalidateQueries({ queryKey: qk.branchSeries });
    },
  });
}

/** Crear, desactivar o reactivar un local cambia los locales activos, las cuentas y el personal: se vuelve a leer todo eso. */
function useRefreshBranches() {
  const qc = useQueryClient();
  return () => {
    for (const key of [qk.config, qk.branchSeries, qk.accounts, qk.staff, qk.workers, qk.branchStock, ["kiosk"], ["dashboard"], ["transfers"]]) void qc.invalidateQueries({ queryKey: key });
  };
}

export function useCreateBranch() {
  const refresh = useRefreshBranches();
  return useMutation({ mutationFn: (input: BranchCreateInput) => api.createBranch(input), onSuccess: refresh });
}

export function useSetBranchActive() {
  const refresh = useRefreshBranches();
  return useMutation({
    mutationFn: ({ id, active, reason }: { id: BranchId; active: boolean; reason?: string }) => (active ? api.activateBranch(id) : api.deactivateBranch(id, reason ?? "")),
    onSuccess: refresh,
  });
}

export function useUpdateRules() {
  const patch = useConfigPatch();
  return useMutation({ mutationFn: (input: RulesInput) => api.updateRules(input), onSuccess: (r) => patch((c) => ({ ...c, ...r })) });
}

export function useSaveAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: AccountInput }) => (id ? api.updateAccount(id, input) : api.createAccount(input)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.accounts });
      void qc.invalidateQueries({ queryKey: qk.staff });
    },
  });
}

/* ------------------------------ Auditoría ------------------------------ */

/** Una página del registro de auditoría. Mientras llega la siguiente se sigue mostrando la anterior. */
export const useAuditLog = (query: AuditQuery, enabled = true) =>
  useQuery({ queryKey: qk.audit(query), queryFn: () => api.listAudit(query), staleTime: 15_000, enabled, placeholderData: (prev) => prev });

/* ------------------------------ Consola interna de Digi!HME ------------------------------ */

/** Boticas clientes, por páginas. Solo con la sesión del operador. */
export const useTenants = (query: TenantsQuery, enabled = true) =>
  useQuery({ queryKey: qk.tenants(query), queryFn: () => platformApi.listTenants(query), staleTime: 15_000, enabled, placeholderData: (prev) => prev });

/** Detalle de solo lectura de una botica (consola interna). */
export const useTenant = (code: string | null) =>
  useQuery({ queryKey: qk.tenant(code ?? ""), queryFn: () => platformApi.getTenant(code ?? ""), enabled: !!code, staleTime: 15_000 });

/** Resumen de la plataforma (consola interna). */
export const useMetrics = (enabled = true) => useQuery({ queryKey: qk.platformMetrics, queryFn: () => platformApi.getMetrics(), staleTime: 30_000, enabled });

/** Crea una botica con su dueño y una contraseña temporal (consola interna). */
/** El dueño cambia su propia contraseña. No guarda nada en la caché: las contraseñas solo viajan en la petición. */
export const useChangePassword = () => useMutation({ mutationFn: (input: ChangePasswordInput) => api.changePassword(input) });

export function useCreateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTenantInput) => platformApi.createTenant(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      void qc.invalidateQueries({ queryKey: qk.platformMetrics });
    },
  });
}

export function useUpdateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, input }: { code: string; input: TenantAction }) => platformApi.updateTenant(code, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      void qc.invalidateQueries({ queryKey: ["platform-tenant"] });
      void qc.invalidateQueries({ queryKey: qk.platformMetrics });
    },
  });
}

/** Pagos de la suscripción de una botica, del más reciente al más antiguo (consola interna), por páginas. */
export const usePlatformPayments = (code: string | null, page = 1) =>
  useQuery({ queryKey: qk.tenantPayments(code ?? "", page), queryFn: () => platformApi.listPayments(code ?? "", { page }), enabled: !!code, staleTime: 15_000, placeholderData: (prev) => prev });

/** Registra un pago: renueva la cuenta, así que refresca el detalle, la lista, las métricas y los pagos. */
export function useRegisterPayment(code: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PaymentInput) => platformApi.registerPayment(code, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["platform-tenants"] });
      void qc.invalidateQueries({ queryKey: ["platform-tenant"] });
      void qc.invalidateQueries({ queryKey: ["platform-payments"] });
      void qc.invalidateQueries({ queryKey: qk.platformMetrics });
    },
  });
}
