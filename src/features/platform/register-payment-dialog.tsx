"use client";

import { useState } from "react";
import type { SubscriptionPaymentMethod, TenantSummary } from "@/lib/api/types";
import { errorMessage } from "@/lib/api";
import { usePlans, useRegisterPayment } from "@/lib/queries";
import { limaDay, renewalAfterPayment } from "@/lib/domain/account";
import { PAYMENT_MAX_MONTHS, PAYMENT_METHODS, PAYMENT_METHOD_LABEL, PAYMENT_MIN_MONTHS, REFERENCE_MAX, initialPaymentForm, paymentFormError, paymentFormInput, withPaymentMonths, type PaymentFormState } from "@/lib/domain/payments";
import { priceForPlanName } from "@/lib/domain/plans";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { notify } from "@/components/ui/toast";
import { dateShort, soles } from "@/lib/format";

const MONTH_OPTIONS = Array.from({ length: PAYMENT_MAX_MONTHS - PAYMENT_MIN_MONTHS + 1 }, (_, i) => PAYMENT_MIN_MONTHS + i);

/**
 * El operador de Digi!HME registra un pago de la suscripción (transferencia, Yape, depósito...). Renueva la cuenta.
 * La clave de idempotencia se crea una vez al abrir el diálogo: si el operador toca dos veces o reintenta tras un error de red,
 * el servidor devuelve el mismo pago y no cobra doble.
 */
export function RegisterPaymentDialog({ tenant, onClose }: { tenant: TenantSummary; onClose: () => void }) {
  const plans = usePlans();
  const mutation = useRegisterPayment(tenant.code);
  const [today] = useState(() => limaDay(Date.now()));
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const price = priceForPlanName(plans.data, tenant.planName);
  const [form, setForm] = useState<PaymentFormState>(() => initialPaymentForm(undefined, today));
  // El catálogo de planes puede llegar después de abrir el diálogo: si el monto aún no se tocó, se completa con el precio del plan.
  const shown = !form.amountEdited && form.amount === "" && price !== undefined ? withPaymentMonths(form, form.months, price) : form;

  const set = (patch: Partial<PaymentFormState>) => setForm({ ...shown, ...patch });
  const problem = paymentFormError(shown, idempotencyKey, today);
  const renewal = renewalAfterPayment(tenant, shown.months, today);

  const submit = () => {
    if (problem || mutation.isPending) return;
    mutation.mutate(paymentFormInput(shown, idempotencyKey), {
      onSuccess: () => {
        notify("Pago registrado");
        onClose();
      },
      onError: (e) => notify(errorMessage(e), "warn"),
    });
  };

  return (
    <Dialog
      title={`Registrar pago · ${tenant.name}`}
      description="Anota el dinero que ya recibiste. La cuenta se renueva y queda en la auditoría."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Volver</Button>
          <Button variant="primary" disabled={!!problem || mutation.isPending} loading={mutation.isPending} onClick={submit}>
            Registrar pago
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="rounded-xl bg-subtle p-3 text-sm text-fg-2">
          <b>{tenant.name}</b> <span className="text-muted">({tenant.code})</span> · {tenant.planName}
          {price !== undefined ? ` · ${soles(price)} al mes` : ""}
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Meses que paga">
            <Select value={shown.months} onChange={(e) => setForm(withPaymentMonths(shown, Number(e.target.value), price))}>
              {MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} {m === 1 ? "mes" : "meses"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cómo pagó">
            <Select value={shown.method} onChange={(e) => set({ method: e.target.value as SubscriptionPaymentMethod })}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Monto recibido (S/, con IGV)" hint={price !== undefined ? `Sugerido: ${soles(price * shown.months)}. Puedes cambiarlo.` : "Escribe lo que recibiste."}>
            <Input inputMode="decimal" value={shown.amount} onChange={(e) => set({ amount: e.target.value, amountEdited: true })} placeholder="0.00" autoComplete="off" />
          </Field>
          <Field label="Fecha del pago">
            <Input type="date" value={shown.paidOn} max={today} onChange={(e) => set({ paidOn: e.target.value })} />
          </Field>
        </div>

        <Field label="Referencia (opcional)" hint="No escribas números de cuenta ni de tarjeta.">
          <Input value={shown.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={REFERENCE_MAX} placeholder="Ej.: operación 123456" autoComplete="off" />
        </Field>

        <p className="rounded-xl bg-info-bg p-3 text-sm text-info-fg" aria-live="polite">
          Renovará hasta el <b>{dateShort(renewal.periodTo)}</b>
        </p>
        {problem && <p className="text-xs text-danger-fg">{problem}</p>}
      </form>
    </Dialog>
  );
}
