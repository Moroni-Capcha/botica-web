"use client";

import { useState } from "react";
import { AlarmClock, Check, CircleCheck, Clock, Lock, Minus, Receipt, type LucideIcon } from "lucide-react";
import { errorMessage, type PublicConfig } from "@/lib/api";
import { useAccount, useAccountPayments, usePaymentInfo, usePlans } from "@/lib/queries";
import { ALL_MODULES, STATUS_LABEL, daysLeft, effectiveStatus, limaDay, paymentOverdueMessage } from "@/lib/domain/account";
import { PAYMENT_METHOD_LABEL } from "@/lib/domain/payments";
import { priceForPlanName } from "@/lib/domain/plans";
import { dateShort, soles } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Table, td } from "@/components/ui/table";
import { planUsage } from "@/lib/domain/settings";
import { NAV } from "@/lib/nav";
import { cn } from "@/lib/cn";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Empty } from "@/components/ui/empty";
import type { Tone } from "@/components/ui/tone";

/** Estado de la cuenta: tono + icono + texto (el color nunca va solo). */
const BADGE: Record<"trial" | "active" | "overdue" | "suspended", { tone: Tone; icon: LucideIcon }> = {
  trial: { tone: "info", icon: Clock },
  active: { tone: "success", icon: CircleCheck },
  overdue: { tone: "warning", icon: AlarmClock },
  suspended: { tone: "danger", icon: Lock },
};
const fmtDay = (d: string) => new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** Pestaña "Plan y facturación": plan, uso de locales, estado de la cuenta y módulos incluidos. */
export function PlanBilling({ config }: { config: PublicConfig }) {
  const { data: account, isLoading, isError } = useAccount();
  const price = priceForPlanName(usePlans().data, config.plan.name);
  const plan = planUsage([...config.branches, ...config.closedBranches], config.plan.maxBranches);
  const today = limaDay(Date.now());

  if (isLoading) return <Card padding="none" className="h-72 animate-pulse bg-sunken" aria-busy="true" />;
  if (isError || !account) return (
      <Card padding="none">
        <Empty icon={Receipt} title="No se pudo leer tu plan">Intenta de nuevo en un momento.</Empty>
      </Card>
    );

  const status = effectiveStatus(account, today);
  const unpaid = paymentOverdueMessage(account, today);
  const when =
    status === "trial" && account.trialEndsAt
      ? `Prueba gratis hasta el ${fmtDay(account.trialEndsAt)} (${Math.max(0, daysLeft(account.trialEndsAt, today))} días).`
      : status === "active" && account.renewsAt
        ? `Se renueva el ${fmtDay(account.renewsAt)}.`
        : status === "overdue"
          ? (unpaid ?? "Tu plan está vencido. Regulariza el pago con Digi!HME.")
          : status === "suspended"
            ? (unpaid ?? "Cuenta en solo lectura. Contacta a Digi!HME para reactivarla.")
            : null;
  const modules = ALL_MODULES.map((id) => ({ id, label: NAV.find((n) => n.id === id)?.label ?? id, included: account.modules.includes(id) }));

  return (
    <div className="grid gap-4">
      <Card as="section" className="grid gap-4 sm:grid-cols-3" aria-label="Resumen del plan">
        <div>
          <p className="text-xs font-medium text-muted">Plan</p>
          <p className="mt-1 text-lg font-semibold text-fg">{config.plan.name}</p>
          {price !== undefined && <p className="text-sm tabular-nums text-fg-2">{soles(price)} al mes (con IGV)</p>}
        </div>
        <div>
          <p className="text-xs font-medium text-muted">Locales</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-fg">
            {plan.active} de {plan.max}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-muted">Estado de la cuenta</p>
          <p className="mt-1">
            <StatusChip status={status} />
          </p>
        </div>
        {when && <p className="text-sm text-fg-2 sm:col-span-3">{when}</p>}
      </Card>

      <Card as="section" aria-label="Módulos incluidos">
        <h2 className="text-sm font-semibold text-fg">Módulos de tu plan</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((m) => (
            <li key={m.id} className={cn("flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm", m.included ? "border-line text-fg" : "border-dashed border-line text-muted")}>
              {m.label}
              {m.included ? (
                <Chip tone="success">
                  <Check className="h-3 w-3 shrink-0" aria-hidden /> Incluido
                </Chip>
              ) : (
                <Chip>
                  <Minus className="h-3 w-3 shrink-0" aria-hidden /> No incluido
                </Chip>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <HowToPay />
      <MyPayments />

      <Card as="section" aria-label="Facturas">
        <h2 className="text-sm font-semibold text-fg">Facturas</h2>
        <p className="mt-2 text-sm text-muted">Próximamente: facturas de tu plan.</p>
      </Card>
    </div>
  );
}

/** "Cómo pagar": los datos los configura Digi!HME en el servidor; sin configurar se pide a Digi!HME. */
function HowToPay() {
  const { data, isLoading, isError, refetch } = usePaymentInfo();
  return (
    <Card as="section" aria-label="Cómo pagar">
      <h2 className="text-sm font-semibold text-fg">Cómo pagar</h2>
      {isLoading ? (
        <div className="mt-3 h-16 animate-pulse rounded-xl bg-sunken" aria-busy="true" />
      ) : isError || !data ? (
        <div className="mt-2 grid justify-items-start gap-2" role="alert">
          <p className="text-sm text-danger-fg">No se pudieron leer los datos para pagar.</p>
          <Button size="sm" onClick={() => void refetch()}>
            Reintentar
          </Button>
        </div>
      ) : data.methods.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Pide a Digi!HME los datos para pagar.</p>
      ) : (
        <>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {data.methods.map((m, i) => (
              <li key={`${m.label}-${i}`} className="min-w-0 rounded-xl border border-line px-3 py-2 text-sm">
                <p className="font-semibold text-fg">{m.label}</p>
                <p className="break-words text-fg-2">{m.detail}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">Cuando pagues, Digi!HME registra tu pago y tu plan se renueva.</p>
        </>
      )}
    </Card>
  );
}

/** "Mis pagos": historial de pagos de la suscripción, del más reciente al más antiguo. */
function MyPayments() {
  const [page, setPage] = useState(1);
  const payments = useAccountPayments(page);
  const data = payments.data;
  return (
    <Card as="section" padding="none" aria-label="Mis pagos">
      <h2 className="px-4 pt-4 text-sm font-semibold text-fg sm:px-5">Mis pagos</h2>
      <div className="mt-3 overflow-hidden rounded-b-xl border-t border-line">
        {payments.error ? (
          <div className="grid justify-items-start gap-3 p-4" role="alert">
            <p className="text-sm text-danger-fg">{errorMessage(payments.error)}</p>
            <Button size="sm" onClick={() => void payments.refetch()}>
              Reintentar
            </Button>
          </div>
        ) : !data ? (
          <div className="h-16 animate-pulse bg-sunken" aria-busy="true" />
        ) : data.items.length === 0 ? (
          <Empty icon={Receipt} title="Todavía no hay pagos registrados." compact />
        ) : (
          <div className={cn("transition-opacity", payments.isFetching && "opacity-60")}>
            <Table minWidth={560} head={["Fecha de pago", "Periodo cubierto", "Método", { label: "Monto", align: "right" }, "Referencia"]}>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <td className={cn(td, "whitespace-nowrap tabular-nums")}>{dateShort(p.paidOn)}</td>
                  <td className={cn(td, "whitespace-nowrap text-xs tabular-nums text-fg-2")}>
                    {dateShort(p.periodFrom)} al {dateShort(p.periodTo)}
                    <span className="block text-muted">
                      {p.months} {p.months === 1 ? "mes" : "meses"}
                    </span>
                  </td>
                  <td className={td}>{PAYMENT_METHOD_LABEL[p.method]}</td>
                  <td className={cn(td, "whitespace-nowrap text-right font-medium tabular-nums")}>{soles(p.amount)}</td>
                  <td className={cn(td, "max-w-40 break-words text-xs text-fg-2")}>{p.reference ?? "—"}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}
        {data && data.total > data.pageSize && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} busy={payments.isFetching} noun="pagos" />}
      </div>
    </Card>
  );
}

function StatusChip({ status }: { status: keyof typeof BADGE }) {
  const { tone, icon: Icon } = BADGE[status];
  return (
    <Chip tone={tone} className="px-2.5 py-1 text-xs">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> {STATUS_LABEL[status]}
    </Chip>
  );
}
