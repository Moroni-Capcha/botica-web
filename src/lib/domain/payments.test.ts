import { describe, expect, it } from "vitest";
import type { PaymentInput } from "@/lib/api/types";
import { checkPaymentInput, sortPayments, suggestedAmount } from "./payments";

const today = "2026-12-04";
const ok: PaymentInput = { months: 3, method: "yape", amount: 389.4, idempotencyKey: "3f6c1a52-8d0e-4c0b" };
const message = (input: PaymentInput) => {
  const r = checkPaymentInput(input, today);
  if (r.ok) throw new Error("Debía fallar");
  expect(r.code).toBe("DATOS_INVALIDOS");
  expect(r.status).toBe(400);
  return r.message;
};

describe("monto sugerido", () => {
  it("precio mensual con IGV por los meses, con 2 decimales", () => {
    expect(suggestedAmount(129.8, 1)).toBe(129.8);
    expect(suggestedAmount(129.8, 3)).toBe(389.4);
    expect(suggestedAmount(59, 12)).toBe(708);
    expect(suggestedAmount(0.1, 3)).toBe(0.3); // sin 0.30000000000000004
  });
});

describe("validación de un pago", () => {
  it("acepta un pago válido y pone hoy como fecha", () => {
    expect(checkPaymentInput(ok, today)).toEqual({ ok: true, input: { months: 3, method: "yape", amount: 389.4, paidOn: today, idempotencyKey: "3f6c1a52-8d0e-4c0b" } });
  });

  it("normaliza el monto, la referencia y respeta la fecha dada", () => {
    const r = checkPaymentInput({ months: 1, method: "transferencia", amount: 129.799, reference: "  Op. 45821  ", paidOn: "2026-12-01", idempotencyKey: "abcdefgh" }, today);
    expect(r).toEqual({ ok: true, input: { months: 1, method: "transferencia", amount: 129.8, paidOn: "2026-12-01", idempotencyKey: "abcdefgh", reference: "Op. 45821" } });
  });

  it("una referencia vacía no se guarda", () => {
    const r = checkPaymentInput({ ...ok, reference: "   " }, today);
    expect(r.ok && "reference" in r.input).toBe(false);
  });

  it("los meses van de 1 a 12, enteros", () => {
    for (const months of [0, 13, 1.5, -1, Number.NaN]) expect(message({ ...ok, months })).toBe("Elige de 1 a 12 meses.");
    expect(checkPaymentInput({ ...ok, months: 1 }, today).ok).toBe(true);
    expect(checkPaymentInput({ ...ok, months: 12 }, today).ok).toBe(true);
  });

  it("el medio de pago es uno de la lista", () => {
    expect(message({ ...ok, method: "efectivo" as never })).toBe("Elige cómo pagó.");
    for (const method of ["transferencia", "yape", "deposito", "otro"] as const) expect(checkPaymentInput({ ...ok, method }, today).ok).toBe(true);
  });

  it("el monto es mayor que cero", () => {
    for (const amount of [0, -5, 0.004, Number.NaN, Number.POSITIVE_INFINITY, "10" as never]) expect(message({ ...ok, amount })).toBe("Escribe un monto mayor que cero.");
    expect(checkPaymentInput({ ...ok, amount: 0.01 }, today).ok).toBe(true);
  });

  it("la referencia admite hasta 60 caracteres", () => {
    expect(checkPaymentInput({ ...ok, reference: "a".repeat(60) }, today).ok).toBe(true);
    expect(message({ ...ok, reference: "a".repeat(61) })).toBe("La referencia admite hasta 60 caracteres.");
  });

  it("rechaza lo que parece número de cuenta o de tarjeta, pero deja pasar números de operación", () => {
    expect(message({ ...ok, reference: "4111 1111 1111 1111" })).toMatch(/números de cuenta ni de tarjeta/);
    expect(message({ ...ok, reference: "CCI 002-123-001234567890-12" })).toMatch(/números de cuenta ni de tarjeta/);
    expect(checkPaymentInput({ ...ok, reference: "Op. 0045821" }, today).ok).toBe(true);
    expect(checkPaymentInput({ ...ok, reference: "Op 123456789012" }, today).ok).toBe(true); // 12 dígitos
  });

  it("la clave de idempotencia lleva de 8 a 64 letras, números, guion o guion bajo", () => {
    for (const idempotencyKey of ["", "corta", "a".repeat(65), "con espacio 123", "ñandú-12345", undefined as never]) expect(message({ ...ok, idempotencyKey })).toMatch(/clave de la operación/);
    for (const idempotencyKey of ["abcdefgh", "a".repeat(64), "A_b-C_d-1", crypto.randomUUID()]) expect(checkPaymentInput({ ...ok, idempotencyKey }, today).ok).toBe(true);
  });

  it("la fecha del pago es un día real y no es futura", () => {
    expect(message({ ...ok, paidOn: "2026-12-05" })).toBe("La fecha del pago no puede ser futura.");
    expect(message({ ...ok, paidOn: "2026-02-30" })).toBe("Escribe la fecha del pago.");
    expect(message({ ...ok, paidOn: "04/12/2026" })).toBe("Escribe la fecha del pago.");
    expect(checkPaymentInput({ ...ok, paidOn: today }, today).ok).toBe(true);
  });
});

describe("orden de los pagos", () => {
  it("el más reciente primero: por día de pago, luego por registro", () => {
    const p = (id: string, paidOn: string, createdAt: string) => ({ id, paidOn, createdAt });
    const list = [p("p1", "2026-10-04", "2026-10-04T10:00:00.000Z"), p("p3", "2026-12-04", "2026-12-04T09:00:00.000Z"), p("p2", "2026-11-04", "2026-11-04T10:00:00.000Z"), p("p4", "2026-12-04", "2026-12-04T11:00:00.000Z")];
    expect(sortPayments(list).map((x) => x.id)).toEqual(["p4", "p3", "p2", "p1"]);
    expect(list[0]!.id).toBe("p1"); // no modifica la lista original
  });
});
