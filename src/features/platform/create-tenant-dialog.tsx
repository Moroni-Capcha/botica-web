"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { CreateTenantResult } from "@/lib/api/types";
import { errorMessage, isApiError } from "@/lib/api";
import { useCreateTenant, usePlans } from "@/lib/queries";
import { REASON_MAX, checkNewTenant } from "@/lib/domain/platform";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { notify } from "@/components/ui/toast";
import { soles } from "@/lib/format";

/** Mensajes claros para los errores que la consola sabe explicar; el resto usa el mensaje del servidor. */
function createError(e: unknown): string {
  if (isApiError(e)) {
    if (e.code === "CODIGO_EN_USO") return "Ese código ya lo usa otra botica. Prueba con otro.";
    if (e.code === "CORREO_EN_USO") return "Ese correo ya tiene una cuenta. Usa otro correo para el dueño.";
    if (e.code === "DATOS_INVALIDOS") return `Revisa los datos: ${e.message}`;
  }
  return errorMessage(e);
}

/**
 * Crea una botica con su dueño. La contraseña temporal llega una sola vez: solo vive en el estado de este diálogo
 * (no se guarda ni se registra) y se pierde al cerrarlo.
 */
export function CreateTenantDialog({ onClose }: { onClose: () => void }) {
  const plans = usePlans();
  const mutation = useCreateTenant();
  const [form, setForm] = useState({ boticaName: "", code: "", ownerName: "", email: "", plan: "", reason: "" });
  const [result, setResult] = useState<CreateTenantResult | null>(null);
  const [copied, setCopied] = useState(false);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const check = checkNewTenant(form);
  const problem = check.ok ? null : check.message;

  const submit = () => {
    if (!check.ok) return;
    mutation.mutate(check.input, {
      onSuccess: (r) => {
        setResult(r);
        mutation.reset();
        notify(`Botica creada: ${r.tenant.name}`);
      },
      onError: () => notify("No se pudo crear la botica. Revisa lo marcado e inténtalo de nuevo.", "warn"),
    });
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.temporaryPassword);
      setCopied(true);
    } catch {
      notify("No se pudo copiar. Selecciona la contraseña y cópiala a mano.");
    }
  };

  if (result) {
    return (
      <Dialog
        title="Botica creada"
        description={`${result.tenant.name} (${result.tenant.code}) ya está lista. Entrégale estos datos al dueño.`}
        onClose={onClose}
        footer={<Button variant="primary" onClick={onClose}>Listo</Button>}
      >
        <div className="grid gap-4">
          <dl className="grid gap-3 rounded-xl bg-subtle p-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-muted">Correo del dueño</dt>
              <dd className="font-semibold">{result.ownerEmail}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted">Contraseña temporal</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2">
                <code className="select-all rounded-lg bg-surface px-3 py-1.5 font-mono text-base font-semibold tracking-wide">{result.temporaryPassword}</code>
                <Button size="sm" onClick={() => void copy()}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copiada" : "Copiar"}
                </Button>
              </dd>
            </div>
          </dl>
          <p className="rounded-xl bg-warning-bg p-3 text-sm text-warning-fg" role="note">
            Se muestra una sola vez. Al cerrar esta ventana ya no se podrá ver. Pídele al dueño que la cambie al ingresar.
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Crear botica"
      description="Deja lista la botica y su dueño sin pasar por el registro. Se genera una contraseña temporal para el dueño."
      onClose={onClose}
      footer={
        <>
          {mutation.error && <p className="mr-auto text-sm text-danger-fg" role="alert">{createError(mutation.error)}</p>}
          <Button onClick={onClose}>Volver</Button>
          <Button variant="primary" disabled={!!problem} loading={mutation.isPending} onClick={submit}>
            Crear botica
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre de la botica">
            <Input value={form.boticaName} onChange={set("boticaName")} placeholder="Ej.: Botica San Martín" maxLength={40} autoFocus />
          </Field>
          <Field label="Código" hint="Con este código ingresan. Letras minúsculas, números y guiones.">
            <Input value={form.code} onChange={set("code")} placeholder="Ej.: san-martin" maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </Field>
          <Field label="Nombre del dueño">
            <Input value={form.ownerName} onChange={set("ownerName")} placeholder="Nombre y apellido" />
          </Field>
          <Field label="Correo del dueño">
            <Input type="email" value={form.email} onChange={set("email")} placeholder="dueno@correo.com" autoCapitalize="none" />
          </Field>
        </div>
        <Field label="Plan">
          <Select value={form.plan} onChange={set("plan")} disabled={plans.isLoading}>
            <option value="">Elige un plan</option>
            {(plans.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · hasta {p.maxBranches} {p.maxBranches === 1 ? "local" : "locales"} · {soles(p.priceMonthly)} al mes
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Motivo" hint="Queda registrado en la auditoría de la botica, con tu nombre de Digi!HME.">
          <Input value={form.reason} onChange={set("reason")} placeholder="Ej.: alta pedida por teléfono" maxLength={REASON_MAX} />
        </Field>
      </form>
    </Dialog>
  );
}
