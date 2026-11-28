import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../contract";
import type { CustomerInput } from "../types";

/** Almacenamiento en memoria para que el mock funcione sin navegador. */
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

let api: ApiClient;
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

/** Códigos y estados que el backend responde en estos casos (docs/API.md). */
describe("mock: mismos estados que el backend", () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", memory());
    vi.stubGlobal("sessionStorage", memory());
    const { createMockClient } = await import("./client");
    api = createMockClient();
    const session = await run(api.login("u1", "1234")); // administrador
    sessionStorage.setItem("bh.session", JSON.stringify({ token: session.token }));
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("venta con un producto que no existe: 404 PRODUCTO_NO_EXISTE", async () => {
    const e = await rejects(api.createSale({ branchId: "principal", items: [{ productId: 999_999, presentation: "unidad", qty: 1 }], payment: { method: "efectivo", received: 500 }, document: { type: "boleta" } }));
    expect(e).toMatchObject({ code: "PRODUCTO_NO_EXISTE", status: 404 });
  });

  it("local desconocido en ventas, caja, ingresos y marcaciones: 404 LOCAL_NO_EXISTE", async () => {
    const sale = await rejects(api.createSale({ branchId: "nada", items: [{ productId: 1, presentation: "unidad", qty: 1 }], payment: { method: "efectivo", received: 500 }, document: { type: "boleta" } }));
    expect(sale).toMatchObject({ code: "LOCAL_NO_EXISTE", status: 404 });
    expect(await rejects(api.getCashSession("nada"))).toMatchObject({ code: "LOCAL_NO_EXISTE", status: 404 });
    expect(await rejects(api.openCash("nada", 100))).toMatchObject({ code: "LOCAL_NO_EXISTE", status: 404 });
    const purchase = await rejects(api.createPurchase({ branchId: "nada", supplierId: 1, document: "F001-1", items: [] } as never));
    expect(purchase).toMatchObject({ code: "LOCAL_NO_EXISTE", status: 404 });
    expect(await rejects(api.listMarks({ from: "2026-01-01", to: "2026-01-02", branchId: "nada" }))).toMatchObject({ code: "LOCAL_NO_EXISTE", status: 404 });
  });

  it("el reloj de asistencia y los traslados siguen con 400 como el backend", async () => {
    expect(await rejects(api.listKioskWorkers("nada"))).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
    const t = await rejects(api.sendTransfer({ fromBranchId: "principal", toBranchId: "nada", items: [] } as never));
    expect(t).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
  });

  it("cliente con DNI o RUC repetido: 409 DOCUMENTO_DUPLICADO; el error de formato va primero", async () => {
    const input = (o: Partial<CustomerInput> = {}): CustomerInput => ({ name: "Cliente Prueba", dni: "", ruc: "", phone: "", treatments: [], contactConsent: false, notes: "", ...o });
    const a = await run(api.createCustomer(input({ dni: "71234567" })));
    const b = await run(api.createCustomer(input({ name: "Otra Empresa", ruc: "20123456789" })));
    expect(await rejects(api.createCustomer(input({ dni: "71234567" })))).toMatchObject({ code: "DOCUMENTO_DUPLICADO", status: 409, message: "Ya hay un cliente con ese DNI." });
    expect(await rejects(api.createCustomer(input({ ruc: "20123456789" })))).toMatchObject({ code: "DOCUMENTO_DUPLICADO", status: 409, message: "Ya hay un cliente con ese RUC." });
    expect(await rejects(api.updateCustomer(b.id, input({ name: "Otra Empresa", dni: "71234567" })))).toMatchObject({ code: "DOCUMENTO_DUPLICADO", status: 409 });
    expect(await rejects(api.updateCustomer(a.id, input({ ruc: "20123456789" })))).toMatchObject({ code: "DOCUMENTO_DUPLICADO", status: 409 });
    // Su propio documento no es un duplicado, y un formato malo sigue siendo 400.
    await run(api.updateCustomer(a.id, input({ dni: "71234567", phone: "987654321" })));
    expect(await rejects(api.createCustomer(input({ dni: "123" })))).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
    expect(await rejects(api.createCustomer(input({ dni: "71234567", ruc: "30123456789" })))).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
  });

  it("baja de lote: primero los datos (400) y después el stock (409)", async () => {
    const lot = (await run(api.listLots("principal"))).find((l) => l.qty > 0)!;
    const tooMany = lot.qty + 1000;
    expect(await rejects(api.writeOffLot(lot.id, { units: tooMany, type: "merma", note: "a" }))).toMatchObject({ code: "DATOS_INVALIDOS", status: 400 });
    expect(await rejects(api.writeOffLot(lot.id, { units: tooMany, type: "merma", note: "Se venció en el almacén" }))).toMatchObject({ code: "STOCK_INSUFICIENTE", status: 409 });
  });
});
