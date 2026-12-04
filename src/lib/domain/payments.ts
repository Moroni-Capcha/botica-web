/**
 * Pagos de la suscripción (cobro manual hoy, pasarela después). Reglas puras: el backend debería aplicar los mismos casos
 * (ver "Pagos de la suscripción" en docs/API.md). La renovación de la cuenta está en `account.ts` (`renewalAfterPayment`).
 */
import type { Payment, PaymentInput, SubscriptionPaymentMethod } from "@/lib/api/types";
import { round2 } from "./pharmacy";

export const PAYMENT_MIN_MONTHS = 1;
export const PAYMENT_MAX_MONTHS = 12;
export const REFERENCE_MAX = 60;
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,64}$/;

export const PAYMENT_METHODS: readonly SubscriptionPaymentMethod[] = ["transferencia", "yape", "deposito", "otro"];

export const PAYMENT_METHOD_LABEL: Record<SubscriptionPaymentMethod, string> = { transferencia: "Transferencia", yape: "Yape", deposito: "Depósito", otro: "Otro" };

/** Monto sugerido: precio mensual con IGV por los meses, en soles con 2 decimales. */
export const suggestedAmount = (priceMonthlyWithIgv: number, months: number): number => round2(priceMonthlyWithIgv * months);

export type PaymentCheck =
  | { ok: true; input: Required<Omit<PaymentInput, "reference">> & { reference?: string } }
  | { ok: false; code: "DATOS_INVALIDOS"; message: string; status: 400 };

const isRealDay = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y = 0, m = 0, d = 0] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/**
 * Valida un pago y lo devuelve normalizado (monto con `round2`, referencia sin espacios sobrantes, `paidOn` por defecto hoy).
 * `today` es el día local de Lima (YYYY-MM-DD). La referencia es texto libre, pero nunca números de cuenta ni de tarjeta:
 * 13 o más dígitos seguidos (con o sin espacios y guiones) se rechazan.
 */
export function checkPaymentInput(input: PaymentInput, today: string): PaymentCheck {
  const err = (message: string): PaymentCheck => ({ ok: false, code: "DATOS_INVALIDOS", message, status: 400 });
  if (!Number.isInteger(input.months) || input.months < PAYMENT_MIN_MONTHS || input.months > PAYMENT_MAX_MONTHS) return err(`Elige de ${PAYMENT_MIN_MONTHS} a ${PAYMENT_MAX_MONTHS} meses.`);
  if (!PAYMENT_METHODS.includes(input.method)) return err("Elige cómo pagó.");
  if (typeof input.amount !== "number" || !Number.isFinite(input.amount) || round2(input.amount) <= 0) return err("Escribe un monto mayor que cero.");
  if (typeof input.idempotencyKey !== "string" || !IDEMPOTENCY_KEY.test(input.idempotencyKey)) return err("Falta la clave de la operación (de 8 a 64 caracteres: letras, números, guion y guion bajo).");
  const reference = (input.reference ?? "").trim();
  if (reference.length > REFERENCE_MAX) return err(`La referencia admite hasta ${REFERENCE_MAX} caracteres.`);
  if (/\d{13,}/.test(reference.replace(/[\s-]/g, ""))) return err("No escribas números de cuenta ni de tarjeta: solo el número de operación.");
  const paidOn = input.paidOn ?? today;
  if (!isRealDay(paidOn)) return err("Escribe la fecha del pago.");
  if (paidOn > today) return err("La fecha del pago no puede ser futura.");
  return { ok: true, input: { months: input.months, method: input.method, amount: round2(input.amount), paidOn, idempotencyKey: input.idempotencyKey, ...(reference ? { reference } : {}) } };
}

/** Del más reciente al más antiguo: por día de pago y, a igual día, por el momento en que se registró (y su id, para un orden estable). */
export const sortPayments = <T extends Pick<Payment, "paidOn" | "createdAt" | "id">>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id, "en", { numeric: true }));

/* ------------------------------ Formulario "Registrar pago" (consola) ------------------------------ */

/** Lo que el operador ve y edita en el diálogo. El monto es texto para poder escribirlo con calma. */
export interface PaymentFormState {
  months: number;
  method: SubscriptionPaymentMethod;
  amount: string;
  /** Una vez que el operador toca el monto, ya no se recalcula al cambiar los meses. */
  amountEdited: boolean;
  reference: string;
  paidOn: string;
}

const amountText = (price: number | undefined, months: number): string => (price === undefined ? "" : suggestedAmount(price, months).toFixed(2));

/** Formulario inicial: 1 mes, transferencia, monto sugerido (si se conoce el precio del plan con IGV) y pagado hoy. */
export const initialPaymentForm = (priceMonthlyWithIgv: number | undefined, today: string): PaymentFormState => ({
  months: PAYMENT_MIN_MONTHS, method: "transferencia", amount: amountText(priceMonthlyWithIgv, PAYMENT_MIN_MONTHS), amountEdited: false, reference: "", paidOn: today,
});

/** Cambia los meses; el monto se recalcula salvo que el operador ya lo haya editado. */
export const withPaymentMonths = (form: PaymentFormState, months: number, priceMonthlyWithIgv: number | undefined): PaymentFormState => ({
  ...form, months, amount: form.amountEdited ? form.amount : amountText(priceMonthlyWithIgv, months),
});

/** Monto escrito a número: acepta coma o punto decimal. Vacío o ilegible da NaN (la validación lo rechaza). */
export function parseAmount(text: string): number {
  const t = text.trim().replace(/\s/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

export const paymentFormInput = (form: PaymentFormState, idempotencyKey: string): PaymentInput => ({
  months: form.months, method: form.method, amount: parseAmount(form.amount), paidOn: form.paidOn, idempotencyKey,
  ...(form.reference.trim() ? { reference: form.reference } : {}),
});

/** Primer problema del formulario en español, o `null` si se puede enviar. */
export function paymentFormError(form: PaymentFormState, idempotencyKey: string, today: string): string | null {
  const check = checkPaymentInput(paymentFormInput(form, idempotencyKey), today);
  return check.ok ? null : check.message;
}
