"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Plug, TriangleAlert } from "lucide-react";
import type { BillingEnvironment, BillingSettings, Pharmacy } from "@/lib/api/types";
import { errorMessage } from "@/lib/api";
import { useBillingSettings, useConfig, useUpdateBillingSettings } from "@/lib/queries";
import { billingErrors, missingPharmacyData } from "@/lib/domain/billing-settings";
import { billingSaveMessage, ENVIRONMENT_LABEL, fileToBase64 } from "@/lib/domain/billing-ui";
import { hasErrors } from "@/lib/domain/settings";
import { dateShort } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Field, Input, inputClass } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { notify } from "@/components/ui/toast";
import { cn } from "@/lib/cn";

const ENV_OPTIONS: { id: BillingEnvironment; label: string }[] = [
  { id: "beta", label: ENVIRONMENT_LABEL.beta },
  { id: "production", label: ENVIRONMENT_LABEL.production },
];

/** Pestaña "Facturación": estado de la conexión con SUNAT y formulario para conectarla o actualizarla. */
export function BillingTab({ onGoPharmacy }: { onGoPharmacy: () => void }) {
  const billing = useBillingSettings();
  const config = useConfig();
  if (billing.error) {
    return (
      <Card as="section" aria-label="Facturación electrónica">
        <p className="flex items-center gap-2 text-sm text-danger-fg" role="alert">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden /> {errorMessage(billing.error)}
        </p>
      </Card>
    );
  }
  if (!billing.data || !config.data) return <Card padding="none" className="h-72 animate-pulse bg-sunken" aria-busy="true" />;
  return (
    <div className="grid gap-4">
      <StatusBlock status={billing.data} />
      <BillingForm status={billing.data} pharmacy={config.data.pharmacy} onGoPharmacy={onGoPharmacy} />
    </div>
  );
}

function StatusBlock({ status }: { status: BillingSettings }) {
  const on = status.status === "configurado";
  return (
    <Card as="section" aria-label="Estado de la facturación electrónica">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-fg">Facturación electrónica</h2>
        {on ? (
          <Chip tone="success">
            <CircleCheck className="h-3 w-3 shrink-0" aria-hidden /> Configurada
          </Chip>
        ) : (
          <Chip tone="warning">
            <CircleAlert className="h-3 w-3 shrink-0" aria-hidden /> Sin configurar
          </Chip>
        )}
      </div>
      {on ? (
        <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-5">
          <Item label="RUC" value={status.ruc} mono />
          <Item label="Ambiente" value={status.environment ? ENVIRONMENT_LABEL[status.environment] : null} />
          <Item label="Usuario SOL" value={status.solUser} mono />
          <Item label="Certificado" value={status.certificateName} />
          <Item label="Configurada el" value={status.configuredAt ? dateShort(status.configuredAt) : null} />
        </dl>
      ) : (
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Tus ventas se siguen guardando con normalidad. Los comprobantes esperan y se envían a SUNAT apenas conectes la facturación.
        </p>
      )}
    </Card>
  );
}

function Item({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-sunken px-3 py-2">
      <dt className="text-muted">{label}</dt>
      <dd className={cn("mt-0.5 truncate text-sm font-semibold text-fg", mono && "font-mono tabular-nums")} title={value ?? undefined}>
        {value ?? "—"}
      </dd>
    </div>
  );
}

function BillingForm({ status, pharmacy, onGoPharmacy }: { status: BillingSettings; pharmacy: Pharmacy; onGoPharmacy: () => void }) {
  const configured = status.status === "configurado";
  const save = useUpdateBillingSettings();
  const [ubigeo, setUbigeo] = useState(status.ubigeo ?? "");
  const [solUser, setSolUser] = useState(status.solUser ?? "");
  const [solPassword, setSolPassword] = useState("");
  const [cert, setCert] = useState<{ name: string; base64: string } | null>(null);
  const [certKey, setCertKey] = useState(0); // cambia para vaciar el campo de archivo
  const [certPassword, setCertPassword] = useState("");
  const [environment, setEnvironment] = useState<BillingEnvironment>(status.environment ?? "beta");
  const [tried, setTried] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const errors = billingErrors({ ubigeo, solUser, solPassword, certificate: cert ?? { name: "", base64: "" }, certificatePassword: certPassword, environment }, pharmacy);
  const show = (k: keyof typeof errors) => (tried ? errors[k] : undefined);
  const pharmacyMissing = missingPharmacyData(pharmacy);

  const onFile = async (file: File | undefined) => {
    setReadError(null);
    if (!file) return setCert(null);
    try {
      setCert({ name: file.name, base64: await fileToBase64(file) });
    } catch (e) {
      setCert(null);
      setReadError(errorMessage(e));
    }
  };

  const clearSecrets = () => {
    setSolPassword("");
    setCertPassword("");
    setCert(null);
    setCertKey((k) => k + 1);
  };

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    setTried(true);
    setFailure(null);
    if (hasErrors(errors) || !cert) return;
    save.mutate(
      { ubigeo: ubigeo.trim(), solUser: solUser.trim(), solPassword, certificate: cert, certificatePassword: certPassword, environment },
      {
        onSuccess: () => {
          clearSecrets();
          setTried(false);
          notify(configured ? "Facturación actualizada." : "Facturación conectada. Tus comprobantes ya pueden enviarse a SUNAT.");
        },
        onError: (e) => setFailure(billingSaveMessage(e)),
        // Los secretos viajaron en las variables de la mutación: se sueltan apenas termina.
        onSettled: () => save.reset(),
      },
    );
  };

  return (
    <Card as="section" padding="none" aria-label="Datos de facturación electrónica">
      <form onSubmit={submit} noValidate autoComplete="off">
        <div className="px-4 pt-4 sm:px-5 sm:pt-5">
          <h2 className="text-sm font-semibold text-fg">{configured ? "Actualizar la conexión" : "Conectar con SUNAT"}</h2>
          <p className="mt-0.5 max-w-2xl text-xs text-muted">
            {configured
              ? "Actualizar cambia tu usuario y clave SOL, tu certificado digital y el ambiente. La clave y el certificado no se muestran de nuevo en esta pantalla: hay que volver a escribirlos."
              : "Necesitas tu usuario y clave SOL y tu certificado digital. Los usamos solo para conectar con SUNAT: no se guardan en Digi!HME, pero sí los conserva, protegidos, nuestro proveedor de facturación electrónica para poder emitir tus comprobantes. Puedes pedir que se eliminen al dejar el servicio."}
          </p>
        </div>

        <div className="grid gap-3 px-4 pt-3 sm:grid-cols-2 sm:px-5">
          <div className="grid gap-3 rounded-xl bg-sunken p-3 text-sm sm:col-span-2 sm:grid-cols-2">
            <div className="min-w-0">
              <p className="text-xs text-muted">RUC</p>
              <p className="mt-0.5 font-mono font-semibold tabular-nums text-fg">{pharmacy.ruc.trim() || "—"}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted">Razón social</p>
              <p className="mt-0.5 truncate font-semibold text-fg">{pharmacy.legalName.trim() || "—"}</p>
            </div>
            <p className="text-micro text-muted sm:col-span-2">
              Estos datos salen de{" "}
              <Link href="/ajustes?tab=botica" onClick={onGoPharmacy} className="font-semibold text-brand-ink underline">
                Ajustes &gt; Botica
              </Link>
              .
            </p>
            {pharmacyMissing && (
              <p className="flex items-start gap-1.5 text-xs text-warning-fg sm:col-span-2" role="alert">
                <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>
                  {pharmacyMissing}{" "}
                  <Link href="/ajustes?tab=botica" onClick={onGoPharmacy} className="font-semibold underline">
                    Ir a Botica
                  </Link>
                </span>
              </p>
            )}
          </div>

          <Field label="Ubigeo" error={show("ubigeo")} hint="6 números del distrito de tu domicilio fiscal. Sale en tu ficha RUC de SUNAT.">
            <Input inputMode="numeric" maxLength={6} value={ubigeo} onChange={(e) => setUbigeo(e.target.value.replace(/\D/g, ""))} className="font-mono tabular-nums" aria-invalid={!!show("ubigeo")} placeholder="150101" />
          </Field>
          <Field label="Ambiente" hint="Producción necesita la licencia del proveedor de facturación.">
            <Segmented<BillingEnvironment> label="Ambiente" value={environment} onChange={setEnvironment} options={ENV_OPTIONS} />
          </Field>
          <Field label="Usuario SOL" error={show("solUser")}>
            <Input value={solUser} onChange={(e) => setSolUser(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" className="font-mono" aria-invalid={!!show("solUser")} />
          </Field>
          <Field label="Clave SOL" error={show("solPassword")}>
            <Input type="password" value={solPassword} onChange={(e) => setSolPassword(e.target.value)} maxLength={50} autoComplete="new-password" aria-invalid={!!show("solPassword")} />
          </Field>
          <Field label="Certificado digital (.pfx o .p12)" error={readError ?? show("certificate")} hint={cert ? `Archivo elegido: ${cert.name}` : "Elige el archivo de tu certificado digital."}>
            <input key={certKey} type="file" accept=".pfx,.p12" onChange={(e) => void onFile(e.target.files?.[0])} className={cn(inputClass, "w-full cursor-pointer py-1.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-sunken-strong file:px-3 file:py-1 file:text-xs file:font-medium")} aria-invalid={!!(readError ?? show("certificate"))} />
          </Field>
          <Field label="Clave del certificado" error={show("certificatePassword")}>
            <Input type="password" value={certPassword} onChange={(e) => setCertPassword(e.target.value)} maxLength={100} autoComplete="new-password" aria-invalid={!!show("certificatePassword")} />
          </Field>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-soft px-4 py-3 sm:px-5">
          <div className="mr-auto min-w-0 basis-56 text-sm" aria-live="polite">
            {failure ? (
              <p className="text-danger-fg" role="alert">{failure}</p>
            ) : tried && hasErrors(errors) ? (
              <p className="text-danger-fg">Corrige lo marcado para continuar.</p>
            ) : (
              <p className="text-muted">{configured ? "Puedes actualizar cuando cambies tu clave SOL o renueves el certificado." : "Los datos se envían de forma segura al proveedor de facturación."}</p>
            )}
          </div>
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!!pharmacyMissing}>
            <Plug className="h-4 w-4" aria-hidden /> {configured ? "Actualizar" : "Guardar y conectar"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
