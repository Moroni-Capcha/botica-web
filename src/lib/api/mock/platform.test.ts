import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient, PlatformClient } from "../contract";
import { ALL_MODULES, addMonthsLima, limaDay } from "@/lib/domain/account";
import { addDays } from "@/lib/domain/platform";

/** Almacenamiento en memoria para que el mock funcione sin navegador. */
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

let api: ApiClient;
let platform: PlatformClient;
/** Las llamadas del mock esperan un rato simulado: con relojes falsos se adelantan al instante. */
const run = <T>(p: Promise<T>): Promise<T> => {
  p.catch(() => undefined);
  return vi.runAllTimersAsync().then(() => p);
};
const rejects = async (p: Promise<unknown>) => {
  try {
    await run(p);
  } catch (e) {
    return e as { code: string; status: number; message: string };
  }
  throw new Error("Debía fallar");
};
const reason = "Pidió más tiempo para decidir";
const recent = () => ({ from: new Date(Date.now() - 30 * 86_400_000).toLocaleDateString("en-CA"), to: new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA") });
const setBotica = (token: string) => sessionStorage.setItem("bh.session", JSON.stringify({ token }));
const setOperator = (token: string) => sessionStorage.setItem("bh.platform.session", JSON.stringify({ token }));
let operatorToken = "";
let boticaToken = "";

describe("mock: consola interna de Digi!HME", () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", memory());
    vi.stubGlobal("sessionStorage", memory());
    const { createMockClient } = await import("./client");
    const { createMockPlatformClient } = await import("./platform");
    api = createMockClient();
    platform = createMockPlatformClient();
    operatorToken = (await run(platform.login("SOPORTE@digi-hme.pe", "Consola2026!"))).token;
    boticaToken = (await run(api.loginOwner("dueno@botica-huanuco.pe", "Clave2026!"))).token;
    setOperator(operatorToken);
    setBotica(boticaToken);
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("el ingreso del operador valida correo y contraseña", async () => {
    expect((await rejects(platform.login("soporte@digi-hme.pe", "otra-clave"))).code).toBe("CREDENCIALES_INVALIDAS");
    expect((await rejects(platform.login("dueno@botica-huanuco.pe", "Clave2026!"))).code).toBe("CREDENCIALES_INVALIDAS");
    const s = await run(platform.login("soporte@digi-hme.pe", "Consola2026!"));
    expect(s.operator.email).toBe("soporte@digi-hme.pe");
    expect(Date.parse(s.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("una sesión de botica nunca sirve en la consola, ni al revés", async () => {
    setOperator(boticaToken);
    expect((await rejects(platform.listTenants())).code).toBe("NO_AUTORIZADO");
    setOperator("");
    expect((await rejects(platform.listTenants())).status).toBe(401);
    setBotica(operatorToken);
    expect((await rejects(api.me())).code).toBe("NO_AUTORIZADO");
    setOperator(operatorToken);
    setBotica(boticaToken);
    expect((await run(api.me())).role).toBe("admin");
  });

  it("lista las boticas con su plan, estado y conteos", async () => {
    const page = await run(platform.listTenants());
    const t = page.items.find((x) => x.code === "botica-huanuco")!;
    expect(t).toMatchObject({ planId: "crece", planName: "Plan Crece", maxBranches: 3, status: "active", branches: 2, users: 3 });
    expect(Date.parse(t.createdAt)).toBeLessThan(Date.now());
    expect(t.lastActivityAt).toBeTruthy();
    expect(page.counts.active).toBeGreaterThanOrEqual(1);
    expect(page.page).toBe(1);
  });

  describe("una botica nueva en prueba", () => {
    const code = "farmacia-prueba";
    beforeAll(async () => {
      await run(api.signUp({ boticaName: "Farmacia Prueba", code, ownerName: "Luis Mamani", email: "luis@prueba.pe", password: "Clave2026!", plan: "inicio" }));
    });

    it("aparece en la lista como en prueba y se busca por nombre", async () => {
      const page = await run(platform.listTenants({ q: "prueba" }));
      expect(page.items.map((t) => t.code)).toEqual([code]);
      const t = page.items[0]!;
      expect(t).toMatchObject({ status: "trial", planId: "inicio", branches: 1, users: 1 });
      expect(t.trialEndsAt).toBeTruthy();
      expect(page.counts).toMatchObject({ trial: 1, active: 0 });
      expect((await run(platform.listTenants({ q: "prueba", status: "suspended" }))).items).toEqual([]);
    });

    it("extiende la prueba desde su fecha de fin", async () => {
      const before = (await run(platform.listTenants({ q: "prueba" }))).items[0]!;
      const t = await run(platform.updateTenant(code, { action: "extend_trial", days: 7, reason }));
      const end = Date.parse(`${before.trialEndsAt}T00:00:00Z`) + 7 * 86_400_000;
      expect(t.trialEndsAt).toBe(new Date(end).toISOString().slice(0, 10));
      expect(t.status).toBe("trial");
    });

    it("exige un motivo y valida los días", async () => {
      expect((await rejects(platform.updateTenant(code, { action: "suspend", reason: "no" }))).code).toBe("DATOS_INVALIDOS");
      expect((await rejects(platform.updateTenant(code, { action: "extend_trial", days: 500, reason }))).code).toBe("DATOS_INVALIDOS");
      expect((await rejects(platform.updateTenant("no-existe", { action: "suspend", reason }))).code).toBe("BOTICA_NO_ENCONTRADA");
    });

    it("suspender la deja en solo lectura y reactivar la devuelve; ambas quedan en su auditoría con el motivo", async () => {
      const suspended = await run(platform.updateTenant(code, { action: "suspend", reason: "Pago pendiente de la factura de octubre" }));
      expect(suspended.status).toBe("suspended");
      expect((await rejects(platform.updateTenant(code, { action: "suspend", reason }))).code).toBe("ESTADO_INVALIDO");

      localStorage.setItem("bh.botica", code);
      const owner = await run(api.loginOwner("luis@prueba.pe", "Clave2026!"));
      setBotica(owner.token);
      expect((await run(api.getAccount())).status).toBe("suspended");
      expect((await rejects(api.createSupplier({ name: "Droguería X", ruc: "20512345671", contact: "A", phone: "1", visitDays: "Lun", active: true }))).code).toBe("CUENTA_SUSPENDIDA");

      const back = await run(platform.updateTenant(code, { action: "reactivate", reason: "Pagó la factura" }));
      expect(back.status).toBe("trial");
      expect((await run(api.getAccount())).status).toBe("trial");

      const log = await run(api.listAudit({ ...recent(), action: "cuenta_suspendida" }));
      expect(log.items[0]).toMatchObject({ userId: null, userName: "Digi!HME", role: null, entity: "plan" });
      expect(log.items[0]!.after).toMatchObject({ status: "suspended", reason: "Pago pendiente de la factura de octubre" });
      const reactivated = await run(api.listAudit({ ...recent(), action: "cuenta_reactivada" }));
      expect(reactivated.items).toHaveLength(1);

      localStorage.removeItem("bh.botica");
      setBotica(boticaToken);
    });
  });

  describe("cambio de plan", () => {
    it("no baja a un plan donde no caben los locales activos", async () => {
      const e = await rejects(platform.updateTenant("botica-huanuco", { action: "change_plan", planId: "inicio", reason }));
      expect(e).toMatchObject({ code: "LIMITE_DEL_PLAN", status: 409 });
    });

    it("sube de plan: cambia el límite y los módulos que ve la botica", async () => {
      const t = await run(platform.updateTenant("botica-huanuco", { action: "change_plan", planId: "cadena", reason }));
      expect(t).toMatchObject({ planName: "Plan Cadena", maxBranches: 10, planId: "cadena" });
      expect((await run(api.getAccount())).modules).toEqual([...ALL_MODULES]);
      expect((await run(api.getPublicConfig())).plan).toEqual({ name: "Plan Cadena", maxBranches: 10, modules: [...ALL_MODULES] });
      const log = await run(api.listAudit({ ...recent(), action: "plan_cambiado" }));
      expect(log.items[0]!.before).toEqual({ plan: "Plan Crece", maxBranches: 3 });
      expect(log.items[0]!.after).toMatchObject({ plan: "Plan Cadena", maxBranches: 10, reason });
    });
  });

  describe("detalle de una botica", () => {
    it("responde 404 si el código no existe y exige la sesión del operador", async () => {
      expect((await rejects(platform.getTenant("no-existe"))).code).toBe("BOTICA_NO_ENCONTRADA");
      expect((await rejects(platform.getTenant("no-existe"))).status).toBe(404);
      setOperator(boticaToken);
      expect((await rejects(platform.getTenant("botica-huanuco"))).code).toBe("NO_AUTORIZADO");
      setOperator(operatorToken);
    });

    it("trae locales, personal, actividad y el historial de Digi!HME (lo más reciente primero)", async () => {
      await run(platform.updateTenant("botica-huanuco", { action: "suspend", reason: "Pago pendiente de octubre" }));
      await run(platform.updateTenant("botica-huanuco", { action: "reactivate", reason: "Pagó la factura" }));
      const d = await run(platform.getTenant("botica-huanuco"));
      expect(d.tenant.code).toBe("botica-huanuco");
      expect(d.branches.length).toBeGreaterThanOrEqual(2);
      expect(d.branches.every((b) => b.closed === !b.active)).toBe(true);
      expect(d.staff.length).toBeGreaterThanOrEqual(3);
      expect(d.staff.some((s) => s.role === "admin")).toBe(true);
      expect(d.activity.salesLast30Days).toBeGreaterThan(0);
      const v = d.activity.vouchersLast30Days;
      expect(v.accepted + v.pending + v.rejected).toBeLessThanOrEqual(d.activity.salesLast30Days);
      expect(d.history.length).toBeLessThanOrEqual(20);
      expect(d.history.slice(0, 2).map((h) => h.action)).toEqual(["cuenta_reactivada", "cuenta_suspendida"]);
      expect(d.history[1]!.reason).toBe("Pago pendiente de octubre");
      expect(d.history.every((h, i) => i === 0 || Date.parse(d.history[i - 1]!.at) >= Date.parse(h.at))).toBe(true);
    });

    it("no filtra DNI, nombres de clientes, PIN ni líneas de venta", async () => {
      const d = await run(platform.getTenant("botica-huanuco"));
      const text = JSON.stringify(d);
      expect(text).not.toMatch(/\b\d{8}\b|\b\d{11}\b/);
      expect(text).not.toMatch(/"(pin|password|email|customerName|customerDocId|items|document)"/);
      const pins = [...text.matchAll(/"(?:1234|1111|2222|4101|4102|4103|4104|4201|4202|4203)"/g)];
      expect(pins).toEqual([]);
      const customers = await run(api.listCustomers());
      for (const c of customers.slice(0, 20)) expect(text).not.toContain(c.name);
      expect(Object.keys(d.staff[0]!).sort()).toEqual(["active", "lastLoginAt", "name", "role"]);
    });
  });

  describe("métricas de la plataforma", () => {
    it("exige la sesión del operador", async () => {
      setOperator(boticaToken);
      expect((await rejects(platform.getMetrics())).code).toBe("NO_AUTORIZADO");
      setOperator(operatorToken);
    });

    it("resume todas las boticas y coincide con la lista", async () => {
      const m = await run(platform.getMetrics());
      const all = await run(platform.listTenants({ pageSize: 100 }));
      expect(m.counts).toEqual(all.counts);
      expect(m.newTenantsByMonth).toHaveLength(6);
      expect(m.newTenantsByMonth.every((x) => /^\d{4}-\d{2}$/.test(x.month) && x.count >= 0)).toBe(true);
      expect(m.inactive.length).toBeLessThanOrEqual(10);
      expect(m.trialsEndingSoon.length).toBeLessThanOrEqual(10);
      expect(m.monthlyRecurringRevenue.withIgv).toBeGreaterThanOrEqual(m.monthlyRecurringRevenue.withoutIgv);
    });

    it("no lleva datos personales", async () => {
      const text = JSON.stringify(await run(platform.getMetrics()));
      expect(text).not.toMatch(/\b\d{8}\b|\b\d{11}\b/);
      expect(text).not.toMatch(/"(pin|password|email|customerName|customerDocId|items|document)"/);
    });
  });

  it("pagina la lista de boticas", async () => {
    const all = await run(platform.listTenants({ pageSize: 100 }));
    expect(all.total).toBeGreaterThanOrEqual(2);
    const first = await run(platform.listTenants({ page: 1, pageSize: 1 }));
    const second = await run(platform.listTenants({ page: 2, pageSize: 1 }));
    expect(first).toMatchObject({ page: 1, pageSize: 1, total: all.total });
    expect(first.items[0]!.code).not.toBe(second.items[0]!.code);
    expect(first.counts).toEqual(all.counts);
  });

  describe("crear una botica", () => {
    const base = { boticaName: "Botica Aurora", code: "botica-aurora", ownerName: "Lucía Paredes", email: "lucia@aurora.pe", plan: "inicio", reason: "Alta pedida por soporte" };

    it("crea la botica en prueba y devuelve la clave temporal una sola vez", async () => {
      const r = await run(platform.createTenant(base));
      expect(r.ownerEmail).toBe("lucia@aurora.pe");
      expect(r.temporaryPassword).toHaveLength(12);
      expect(r.tenant).toMatchObject({ code: "botica-aurora", name: "Botica Aurora", status: "trial", users: 1, branches: 1 });
      const detail = await run(platform.getTenant("botica-aurora"));
      expect(JSON.stringify(detail)).not.toContain(r.temporaryPassword);
      expect(detail.history[0]).toMatchObject({ action: "botica_creada", reason: base.reason });
      expect((await run(platform.listTenants({ q: "aurora" }))).items.map((t) => t.code)).toEqual(["botica-aurora"]);
    });

    it("el dueño ingresa con la clave temporal y la auditoría no la guarda", async () => {
      const r = await run(platform.createTenant({ ...base, code: "botica-luna", email: "luna@luna.pe" }));
      const { tenantStore } = await import("../tenant");
      const before = tenantStore.get();
      tenantStore.set("botica-luna");
      try {
        const s = await run(api.loginOwner("luna@luna.pe", r.temporaryPassword));
        expect(s.user.role).toBe("admin");
        expect((await rejects(api.loginOwner("luna@luna.pe", "otra-clave-1"))).code).toBe("CREDENCIALES_INVALIDAS");
      } finally {
        if (before) tenantStore.set(before);
        else tenantStore.clear();
      }
      const audit = (await run(platform.getTenant("botica-luna"))).history;
      expect(JSON.stringify(audit)).not.toContain(r.temporaryPassword);
    });

    it("rechaza código o correo repetidos y datos inválidos", async () => {
      expect((await rejects(platform.createTenant(base))).code).toBe("CODIGO_EN_USO");
      expect((await rejects(platform.createTenant({ ...base, code: "otra-botica" }))).code).toBe("CORREO_EN_USO");
      expect((await rejects(platform.createTenant({ ...base, code: "otra-botica", email: "x@y.pe", plan: "nada" }))).code).toBe("DATOS_INVALIDOS");
    });

    it("exige la sesión del operador", async () => {
      setOperator(boticaToken);
      try {
        expect((await rejects(platform.createTenant({ ...base, code: "sin-permiso", email: "z@z.pe" }))).code).toBe("NO_AUTORIZADO");
      } finally {
        setOperator(operatorToken);
      }
    });
  });

  describe("pagos de la suscripción", () => {
    const code = "botica-pagos";
    const today = () => limaDay(Date.now());
    let seq = 0;
    /** Cada intento de pago lleva su propia clave, como el diálogo real (una por apertura). */
    const key = () => `clave-prueba-${++seq}`;
    const pay = () => ({ months: 2, method: "yape" as const, amount: 100, reference: "Op. 0045821", idempotencyKey: key() });
    const setAccount = async (patch: Partial<import("../types").Account>) => {
      const { tenantDb } = await import("./client");
      const db = tenantDb(code)!;
      db.account = { ...db.account, ...patch };
    };
    const summaryOf = async () => (await run(platform.listTenants({ q: code }))).items[0]!;
    const auditOf = async () => (await import("./client")).tenantDb(code)!.audit.filter((e) => e.action === "pago_registrado");

    beforeAll(async () => {
      await run(platform.createTenant({ boticaName: "Botica Pagos", code, ownerName: "Rosa Pagos", email: "rosa@pagos.pe", plan: "crece", reason: "Alta para probar pagos" }));
    });

    it("exige la sesión del operador y una botica que exista", async () => {
      expect((await rejects(platform.registerPayment("no-existe", pay()))).code).toBe("BOTICA_NO_ENCONTRADA");
      expect((await rejects(platform.listPayments("no-existe"))).status).toBe(404);
      setOperator(boticaToken);
      try {
        expect((await rejects(platform.registerPayment(code, pay()))).code).toBe("NO_AUTORIZADO");
        expect((await rejects(platform.listPayments(code))).code).toBe("NO_AUTORIZADO");
      } finally {
        setOperator(operatorToken);
      }
    });

    it("rechaza datos inválidos (también la clave) sin tocar la cuenta", async () => {
      const before = await summaryOf();
      const ok = pay();
      for (const bad of [{ ...ok, months: 0 }, { ...ok, months: 13 }, { ...ok, amount: 0 }, { ...ok, method: "efectivo" as never }, { ...ok, reference: "a".repeat(61) }, { ...ok, paidOn: "2999-01-01" }, { ...ok, idempotencyKey: "corta" }, { ...ok, idempotencyKey: "con espacios y más" }, { ...ok, idempotencyKey: undefined as never }]) {
        expect(await rejects(platform.registerPayment(code, bad))).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
      }
      expect(await summaryOf()).toEqual(before);
      expect((await run(platform.listPayments(code))).total).toBe(0);
    });

    it("el primer pago saca a la botica de la prueba y la deja activa por los meses pagados", async () => {
      const r = await run(platform.registerPayment(code, pay()));
      const renewsAt = addMonthsLima(today(), 2);
      expect(r.payment).toMatchObject({ id: "p1", boticaCode: code, months: 2, method: "yape", amount: 100, reference: "Op. 0045821", paidOn: today(), periodFrom: today(), periodTo: renewsAt, source: "manual", registeredBy: "Soporte Digi!HME" });
      expect(JSON.stringify(r)).not.toContain("clave-prueba");
      expect(r.tenant).toMatchObject({ code, status: "active", renewsAt });
      expect(r.tenant.trialEndsAt).toBeUndefined();
      expect((await summaryOf()).status).toBe("active");
    });

    it("repetir la misma clave devuelve el pago original: no renueva, no duplica ni audita otra vez", async () => {
      await setAccount({ status: "active", renewsAt: today() });
      const input = { ...pay(), months: 1 };
      const auditBefore = (await auditOf()).length;
      const paymentsBefore = (await run(platform.listPayments(code))).total;
      const first = await run(platform.registerPayment(code, input));
      const again = await run(platform.registerPayment(code, { ...input, amount: 999 })); // el resto del cuerpo se ignora
      expect(again.payment).toEqual(first.payment);
      expect(again.tenant.renewsAt).toBe(addMonthsLima(today(), 1)); // se extendió una sola vez
      expect((await run(platform.listPayments(code))).total).toBe(paymentsBefore + 1);
      expect((await auditOf()).length).toBe(auditBefore + 1);
      // Una clave distinta sí es otro pago.
      const next = await run(platform.registerPayment(code, { ...input, idempotencyKey: key() }));
      expect(next.payment.id).not.toBe(first.payment.id);
      expect(next.payment.periodFrom).toBe(first.payment.periodTo);
    });

    it("pagar antes de tiempo suma desde renewsAt; los pagos salen del más reciente al más antiguo", async () => {
      await setAccount({ status: "active", renewsAt: addDays(today(), 10) });
      const r = await run(platform.registerPayment(code, { months: 1, method: "transferencia", amount: 129.8, idempotencyKey: key() }));
      expect(r.payment.periodFrom).toBe(addDays(today(), 10));
      expect(r.payment.periodTo).toBe(addMonthsLima(addDays(today(), 10), 1));
      expect(r.payment.reference).toBeUndefined();
      const list = await run(platform.listPayments(code));
      expect(list.items[0]!.id).toBe(r.payment.id);
      const ids = list.items.map((p) => p.id);
      const paged = await run(platform.listPayments(code, { page: 2, pageSize: 1 }));
      expect(paged).toMatchObject({ page: 2, pageSize: 1, total: list.total });
      expect(paged.items.map((p) => p.id)).toEqual([ids[1]]);
    });

    it("pasada la gracia queda suspendida; no se reactiva sin pago, y pagar tarde suma desde hoy y la reactiva", async () => {
      await setAccount({ status: "active", renewsAt: addDays(today(), -8) });
      expect((await summaryOf()).status).toBe("suspended");
      expect(await rejects(platform.updateTenant(code, { action: "reactivate", reason }))).toMatchObject({ code: "PAGO_REQUERIDO", status: 409, message: "Para reactivar esta cuenta registra el pago de la renovación." });
      expect((await summaryOf()).status).toBe("suspended");
      const r = await run(platform.registerPayment(code, { months: 1, method: "deposito", amount: 129.8, idempotencyKey: key() }));
      expect(r.payment).toMatchObject({ periodFrom: today(), periodTo: addMonthsLima(today(), 1) });
      expect(r.tenant.status).toBe("active");
    });

    it("reactivar una suspendida a mano con la renovación vigente sigue funcionando", async () => {
      await setAccount({ status: "suspended", renewsAt: addDays(today(), 5) });
      expect((await run(platform.updateTenant(code, { action: "reactivate", reason }))).status).toBe("active");
    });

    it("dentro de la gracia está vencida (avisa) y un pago también la deja al día", async () => {
      await setAccount({ status: "active", renewsAt: addDays(today(), -3) });
      expect((await summaryOf()).status).toBe("overdue");
      expect((await run(platform.registerPayment(code, { months: 1, method: "otro", amount: 129.8, idempotencyKey: key() }))).tenant.status).toBe("active");
    });

    it("deja la auditoría de la botica y el historial de Digi!HME sin datos de cuenta", async () => {
      await setAccount({ status: "active", renewsAt: addDays(today(), -3) });
      const r = await run(platform.registerPayment(code, { months: 1, method: "otro", amount: 129.8, reference: "Op. 7788", idempotencyKey: key() }));
      const entry = (await auditOf()).find((e) => e.entityId === r.payment.id)!;
      expect(entry).toMatchObject({ userId: null, userName: "Digi!HME", entity: "plan", before: { status: "overdue" }, after: { status: "active", months: 1, method: "otro", amount: 129.8, reason: "Op. 7788" } });
      expect(JSON.stringify(entry)).not.toContain("clave-prueba");
      const d = await run(platform.getTenant(code));
      expect(d.history.some((h) => h.action === "pago_registrado" && h.reason === "Op. 7788")).toBe(true);
    });

    it("el dueño ve sus pagos sin el nombre del operador; el encargado no", async () => {
      const own = await run(api.listAccountPayments());
      expect(own.total).toBeGreaterThanOrEqual(1);
      expect(own.items[0]).toMatchObject({ months: 1, source: "manual" });
      expect(JSON.stringify(own)).not.toMatch(/registeredBy|boticaCode|Soporte/);

      const staff = await run(api.login("u2", "1111"));
      setBotica(staff.token);
      try {
        expect((await rejects(api.listAccountPayments())).code).toBe("SIN_PERMISO");
      } finally {
        setBotica(boticaToken);
      }
    });

    it("una cuenta suspendida sigue viendo sus pagos (solo lectura)", async () => {
      const { tenantDb } = await import("./client");
      const original = { ...tenantDb("botica-huanuco")!.account };
      try {
        await run(platform.updateTenant("botica-huanuco", { action: "suspend", reason }));
        expect((await run(api.getAccount())).status).toBe("suspended");
        expect((await run(api.listAccountPayments())).total).toBeGreaterThanOrEqual(1);
      } finally {
        tenantDb("botica-huanuco")!.account = original;
      }
    });

    it("getAccount de la botica muestra el estado con gracia", async () => {
      const { setMockAccount, tenantDb } = await import("./client");
      const original = { ...tenantDb("botica-huanuco")!.account };
      try {
        setMockAccount({ status: "active", renewsAt: addDays(today(), -2) });
        expect((await run(api.getAccount())).status).toBe("overdue");
        setMockAccount({ status: "active", renewsAt: addDays(today(), -9) });
        expect((await run(api.getAccount())).status).toBe("suspended");
        expect((await rejects(api.createSupplier({ name: "Droguería Y", ruc: "20512345671", contact: "A", phone: "1", visitDays: "Lun", active: true }))).code).toBe("CUENTA_SUSPENDIDA");
        setMockAccount({ status: "active", renewsAt: addDays(today(), 30) });
        expect((await run(api.getAccount())).status).toBe("active");
      } finally {
        tenantDb("botica-huanuco")!.account = original;
      }
    });
  });
});
