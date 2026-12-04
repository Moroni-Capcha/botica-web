import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../contract";
import type { AuditEntry, BillingSettingsRequest, Page } from "../types";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

let api: ApiClient;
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
const useToken = (token: string) => sessionStorage.setItem("bh.session", JSON.stringify({ token }));
let adminToken = "";
let encargadoToken = "";

const request: BillingSettingsRequest = {
  ubigeo: "150101", solUser: "MODDATOS", solPassword: "clave-sol", certificate: { name: "nuevo.pfx", base64: "AQIDBA==" },
  certificatePassword: "secreto", environment: "production",
};

describe("mock: facturación de la botica", () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", memory());
    vi.stubGlobal("sessionStorage", memory());
    const { createMockClient } = await import("./client");
    api = createMockClient();
    adminToken = (await run(api.loginOwner("dueno@botica-huanuco.pe", "Clave2026!"))).token;
    encargadoToken = (await run(api.login("u2", "1111"))).token;
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("solo el administrador lee y cambia la facturación", async () => {
    useToken(encargadoToken);
    expect((await rejects(api.getBillingSettings())).code).toBe("SIN_PERMISO");
    expect((await rejects(api.updateBillingSettings(request))).code).toBe("SIN_PERMISO");
  });

  it("la botica de ejemplo ya está configurada y el paso inicial lo avisa", async () => {
    useToken(adminToken);
    const b = await run(api.getBillingSettings());
    expect(b).toMatchObject({ status: "configurado", environment: "beta", ruc: "20609876543" });
    expect((await run(api.getSetup())).billingConfigured).toBe(true);
  });

  it("rechaza datos inválidos con DATOS_INVALIDOS y el mensaje del campo", async () => {
    useToken(adminToken);
    const e = await rejects(api.updateBillingSettings({ ...request, certificate: { name: "a.pem", base64: "AQIDBA==" } }));
    expect(e.code).toBe("DATOS_INVALIDOS");
    expect(e.message).toBe("El certificado debe ser un archivo .pfx o .p12.");
    expect((await rejects(api.updateBillingSettings({ ...request, certificatePassword: "mala" }))).code).toBe("DATOS_INVALIDOS");
  });

  it("simula el proveedor caído sin guardar nada", async () => {
    useToken(adminToken);
    const e = await rejects(api.updateBillingSettings({ ...request, solUser: "CAIDO" }));
    expect([e.code, e.status]).toEqual(["PROVEEDOR_NO_DISPONIBLE", 503]);
    expect((await run(api.getBillingSettings())).environment).toBe("beta");
  });

  it("un segundo guardado actualiza la misma empresa, no devuelve secretos y queda auditado", async () => {
    useToken(adminToken);
    const saved = await run(api.updateBillingSettings(request));
    expect(saved).toMatchObject({ status: "configurado", environment: "production", ruc: "20609876543", solUser: "MODDATOS", certificateName: "nuevo.pfx" });
    expect(JSON.stringify(saved)).not.toMatch(/clave-sol|secreto|AQIDBA/);
    const day = (t: number) => new Date(t).toLocaleDateString("en-CA");
    const log: Page<AuditEntry> = await run(api.listAudit({ from: day(Date.now() - 86_400_000), to: day(Date.now() + 86_400_000), action: "facturacion_configurada", pageSize: 50 }));
    expect(log.items).toHaveLength(1);
    expect(log.items[0]!.after).toEqual({ ruc: "20609876543", environment: "production" });
    expect(JSON.stringify(log.items[0])).not.toMatch(/clave-sol|secreto|AQIDBA/);
  });

  it("simula un RUC ya registrado en el proveedor", async () => {
    useToken(adminToken);
    const cfg = await run(api.getPublicConfig());
    await run(api.updatePharmacy({ ...cfg.pharmacy, ruc: "20000000099" }));
    expect((await rejects(api.updateBillingSettings(request))).code).toBe("RUC_EN_USO");
  });
});
