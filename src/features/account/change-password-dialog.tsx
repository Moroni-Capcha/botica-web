"use client";

import { useState } from "react";
import { isApiError } from "@/lib/api";
import { useChangePassword } from "@/lib/queries";
import { checkNewPassword } from "@/lib/domain/auth";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { notify } from "@/components/ui/toast";

/**
 * El dueño cambia su contraseña cuando quiera (por ejemplo, la temporal que le dio Digi!HME).
 * Las contraseñas solo viven en el estado de este diálogo: no se guardan ni se registran.
 */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const mutation = useChangePassword();
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const serverError = isApiError(mutation.error) ? mutation.error : null;
  const wrongCurrent = serverError?.code === "CONTRASENA_ACTUAL_INCORRECTA";
  const newProblem = form.next ? checkNewPassword(form.current, form.next) : null;
  const againProblem = form.again && form.again !== form.next ? "Las dos contraseñas nuevas no son iguales." : null;
  const ready = !!form.current && !!form.next && !newProblem && form.again === form.next;
  const nextError = newProblem ?? (serverError?.code === "DATOS_INVALIDOS" ? serverError.message : undefined);

  const submit = () => {
    setTouched(true);
    if (!ready) return;
    mutation.mutate(
      { currentPassword: form.current, newPassword: form.next },
      {
        onSuccess: () => {
          notify("Contraseña actualizada");
          onClose();
        },
        onError: () => notify("No se pudo cambiar la contraseña. Revisa lo marcado e inténtalo de nuevo.", "warn"),
      },
    );
  };

  return (
    <Dialog
      title="Cambiar contraseña"
      description="Elige una contraseña nueva para ingresar con tu correo. Tu PIN del mostrador no cambia."
      onClose={onClose}
      footer={
        <>
          {mutation.error && !wrongCurrent && serverError?.code !== "DATOS_INVALIDOS" && (
            <p className="mr-auto text-sm text-danger-fg" role="alert">No pudimos cambiar la contraseña. Intenta de nuevo.</p>
          )}
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" loading={mutation.isPending} disabled={touched && !ready} onClick={submit}>
            Guardar contraseña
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
        <Field label="Contraseña actual" error={wrongCurrent ? "La contraseña actual no es correcta." : undefined}>
          <Input type="password" value={form.current} onChange={set("current")} autoComplete="current-password" autoFocus aria-invalid={wrongCurrent} />
        </Field>
        <Field label="Contraseña nueva" hint="Mínimo 8 caracteres y distinta de la actual." error={nextError}>
          <Input type="password" value={form.next} onChange={set("next")} autoComplete="new-password" aria-invalid={!!nextError} />
        </Field>
        <Field label="Repite la contraseña nueva" error={againProblem ?? undefined}>
          <Input type="password" value={form.again} onChange={set("again")} autoComplete="new-password" aria-invalid={!!againProblem} />
        </Field>
      </form>
    </Dialog>
  );
}
