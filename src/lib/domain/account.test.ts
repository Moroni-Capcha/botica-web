import { describe, expect, it } from "vitest";
import { GRACE_DAYS, accountNotice, addDaysLima, addMonthsLima, paymentOverdueMessage, allowedModules, hasModule, daysLeft, effectiveStatus, isReadOnly, limaDay, renewalAfterPayment } from "./account";

describe("cuenta", () => {
  it("solo la suspendida es de solo lectura", () => {
    expect(isReadOnly("suspended")).toBe(true);
    for (const s of ["trial", "active", "overdue"] as const) expect(isReadOnly(s)).toBe(false);
  });

  it("cuenta los días de prueba que quedan", () => {
    expect(daysLeft("2026-11-10", "2026-10-28")).toBe(13);
    expect(daysLeft("2026-10-28", "2026-10-28")).toBe(0);
    expect(daysLeft("2026-10-27", "2026-10-28")).toBe(-1);
    expect(daysLeft("2027-03-01", "2027-02-28")).toBe(1);
  });

  it("la prueba pasada de su último día queda vencida", () => {
    expect(effectiveStatus({ status: "trial", trialEndsAt: "2026-10-28" }, "2026-10-28")).toBe("trial");
    expect(effectiveStatus({ status: "trial", trialEndsAt: "2026-10-27" }, "2026-10-28")).toBe("overdue");
    expect(effectiveStatus({ status: "trial" }, "2026-10-28")).toBe("trial");
    expect(effectiveStatus({ status: "active", trialEndsAt: "2020-01-01" }, "2026-10-28")).toBe("active");
    expect(effectiveStatus({ status: "suspended" }, "2026-10-28")).toBe("suspended");
  });

  it("una cuenta activa vence con gracia de 7 días y luego se suspende", () => {
    const acc = { status: "active" as const, renewsAt: "2026-12-01" };
    expect(GRACE_DAYS).toBe(7);
    expect(effectiveStatus(acc, "2026-11-20")).toBe("active");
    expect(effectiveStatus(acc, "2026-12-01")).toBe("active"); // el día de renewsAt todavía cubre
    expect(effectiveStatus(acc, "2026-12-02")).toBe("overdue"); // renewsAt + 1
    expect(effectiveStatus(acc, "2026-12-08")).toBe("overdue"); // renewsAt + 7: último día de gracia
    expect(effectiveStatus(acc, "2026-12-09")).toBe("suspended"); // renewsAt + 8
    expect(effectiveStatus(acc, "2027-03-01")).toBe("suspended");
  });

  it("la gracia cruza el cambio de mes y de año", () => {
    const acc = { status: "active" as const, renewsAt: "2026-12-28" };
    expect(effectiveStatus(acc, "2027-01-04")).toBe("overdue");
    expect(effectiveStatus(acc, "2027-01-05")).toBe("suspended");
  });

  it("una cuenta activa sin renewsAt no vence, y los otros estados se respetan", () => {
    expect(effectiveStatus({ status: "active" }, "2030-01-01")).toBe("active");
    expect(effectiveStatus({ status: "suspended", renewsAt: "2026-12-30" }, "2026-12-01")).toBe("suspended");
    expect(effectiveStatus({ status: "overdue", renewsAt: "2026-12-30" }, "2026-12-01")).toBe("overdue");
    expect(effectiveStatus({ status: "trial", trialEndsAt: "2026-12-05", renewsAt: "2020-01-01" }, "2026-12-01")).toBe("trial");
  });

  it("deja solo los módulos del rol que incluye el plan", () => {
    expect(allowedModules(["panel", "pos", "caja"], ["panel", "pos", "reportes", "caja"])).toEqual(["panel", "pos", "caja"]);
    expect(allowedModules([], ["panel"])).toEqual([]);
  });

  it("toma el día de Lima, no el UTC", () => {
    expect(limaDay(Date.parse("2026-10-28T03:00:00Z"))).toBe("2026-10-27"); // 22:00 en Lima
    expect(limaDay(Date.parse("2026-10-28T06:00:00Z"))).toBe("2026-10-28");
  });
});

describe("meses de calendario", () => {
  it("suma meses y ajusta el día al fin de mes", () => {
    expect(addMonthsLima("2026-12-04", 1)).toBe("2027-01-04");
    expect(addMonthsLima("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsLima("2028-01-31", 1)).toBe("2028-02-29"); // año bisiesto
    expect(addMonthsLima("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonthsLima("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonthsLima("2026-12-31", 12)).toBe("2027-12-31");
    expect(addMonthsLima("2026-05-15", 0)).toBe("2026-05-15");
  });
});

describe("renovación por pago", () => {
  const today = "2026-12-04";
  it("pagar antes de tiempo suma desde renewsAt", () => {
    expect(renewalAfterPayment({ renewsAt: "2026-12-20" }, 1, today)).toEqual({ periodFrom: "2026-12-20", periodTo: "2027-01-20" });
  });
  it("pagar el mismo día suma desde hoy", () => {
    expect(renewalAfterPayment({ renewsAt: today }, 3, today)).toEqual({ periodFrom: today, periodTo: "2027-03-04" });
  });
  it("pagar tarde (vencida o suspendida) suma desde hoy, no desde la fecha vieja", () => {
    expect(renewalAfterPayment({ renewsAt: "2026-11-01" }, 2, today)).toEqual({ periodFrom: today, periodTo: "2027-02-04" });
  });
  it("sin renewsAt (prueba) suma desde hoy y ajusta fin de mes", () => {
    expect(renewalAfterPayment({}, 1, "2026-01-31")).toEqual({ periodFrom: "2026-01-31", periodTo: "2026-02-28" });
  });
  it("el resultado deja la cuenta al día", () => {
    const { periodTo } = renewalAfterPayment({ renewsAt: "2026-11-01" }, 1, today);
    expect(effectiveStatus({ status: "active", renewsAt: periodTo }, today)).toBe("active");
  });
});

describe("aviso de cuenta", () => {
  const today = "2026-10-28";
  it("no avisa si la cuenta está activa", () => {
    expect(accountNotice({ status: "active" }, today)).toBeNull();
  });
  it("avisa los días de prueba y se pone en alerta cerca del final", () => {
    expect(accountNotice({ status: "trial", trialEndsAt: "2026-11-10" }, today)).toMatchObject({ tone: "info", message: "Te quedan 13 días de prueba gratis." });
    expect(accountNotice({ status: "trial", trialEndsAt: "2026-10-29" }, today)).toMatchObject({ tone: "warn", message: "Te queda 1 día de prueba gratis." });
    expect(accountNotice({ status: "trial", trialEndsAt: today }, today)?.message).toBe("Tu prueba gratis termina hoy.");
  });
  it("una prueba pasada se avisa como vencida", () => {
    expect(accountNotice({ status: "trial", trialEndsAt: "2026-10-01" }, today)?.tone).toBe("warn");
  });
  it("suspendida es error de solo lectura", () => {
    expect(accountNotice({ status: "suspended" }, today)).toMatchObject({ tone: "error" });
  });
  it("vencida por falta de pago dice hasta cuándo pagar; suspendida, que pague", () => {
    expect(accountNotice({ status: "active", renewsAt: "2026-10-25" }, today)).toMatchObject({ tone: "warn", message: expect.stringContaining("Paga antes del 1 de noviembre de 2026") });
    expect(accountNotice({ status: "active", renewsAt: "2026-10-20" }, today)).toMatchObject({ tone: "error", message: "Tu cuenta está en solo lectura por falta de pago. Paga y Digi!HME la reactiva." });
  });
});

describe("mensaje de pago vencido", () => {
  const today = "2026-10-28";
  it("no dice nada hasta que pasa el día de renovación", () => {
    expect(paymentOverdueMessage({ status: "active", renewsAt: today }, today)).toBeNull();
    expect(paymentOverdueMessage({ status: "active", renewsAt: "2026-11-30" }, today)).toBeNull();
    expect(paymentOverdueMessage({ status: "active" }, today)).toBeNull();
  });
  it("un día después de renewsAt ya está vencida, con la fecha límite a 7 días", () => {
    expect(paymentOverdueMessage({ status: "active", renewsAt: "2026-10-27" }, today)).toBe("Tu plan venció el 27 de octubre de 2026. Paga antes del 3 de noviembre de 2026 para no pasar a solo lectura.");
  });
  it("a 7 días sigue vencida y a 8 pasa a solo lectura", () => {
    expect(paymentOverdueMessage({ status: "active", renewsAt: "2026-10-21" }, today)).toContain("Paga antes del 28 de octubre de 2026");
    expect(paymentOverdueMessage({ status: "active", renewsAt: "2026-10-20" }, today)).toBe("Tu cuenta está en solo lectura por falta de pago. Paga y Digi!HME la reactiva.");
  });
  it("también con el estado que ya calculó el servidor", () => {
    expect(paymentOverdueMessage({ status: "overdue", renewsAt: "2026-10-27" }, today)).toContain("Tu plan venció el 27 de octubre");
    expect(paymentOverdueMessage({ status: "suspended", renewsAt: "2026-10-01" }, today)).toContain("falta de pago");
  });
  it("la prueba y la pausa de un operador dentro de la gracia no cambian", () => {
    expect(paymentOverdueMessage({ status: "trial", trialEndsAt: "2026-10-01", renewsAt: "2026-10-10" }, today)).toBeNull();
    expect(paymentOverdueMessage({ status: "suspended", renewsAt: "2026-10-25" }, today)).toBeNull();
    expect(accountNotice({ status: "trial", trialEndsAt: "2026-10-01" }, today)?.message).toBe("Tu plan está vencido. Regulariza el pago para no perder el acceso.");
  });
  it("suma días de calendario", () => {
    expect(addDaysLima("2026-12-28", 7)).toBe("2027-01-04");
  });
});

describe("módulos del plan", () => {
  it("dice si el plan incluye el módulo", () => {
    expect(hasModule(["panel", "pos"], "pos")).toBe(true);
    expect(hasModule(["panel", "pos"], "asistencia")).toBe(false);
    expect(hasModule([], "panel")).toBe(false);
  });

  it("sin datos de cuenta asume que sí, como el menú", () => {
    expect(hasModule(undefined, "asistencia")).toBe(true);
  });
});
