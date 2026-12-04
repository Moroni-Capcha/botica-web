import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../contract";
import type { AuditEntry, Page } from "../types";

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
const loginOwner = async (pwd: string) => useToken((await run(api.loginOwner(OWNER, pwd))).token);
const OWNER = "dueno@botica-huanuco.pe";

describe("mock: cambio de contraseña del dueño", () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", memory());
    vi.stubGlobal("sessionStorage", memory());
    const { createMockClient } = await import("./client");
    api = createMockClient();
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("rechaza la contraseña actual incorrecta con 400 (no cierra la sesión)", async () => {
    await loginOwner("Clave2026!");
    const e = await rejects(api.changePassword({ currentPassword: "Equivocada1", newPassword: "NuevaClave99" }));
    expect(e).toMatchObject({ code: "CONTRASENA_ACTUAL_INCORRECTA", status: 400 });
  });

  it("rechaza una contraseña nueva corta o igual a la actual", async () => {
    expect((await rejects(api.changePassword({ currentPassword: "Clave2026!", newPassword: "corta" }))).code).toBe("DATOS_INVALIDOS");
    expect((await rejects(api.changePassword({ currentPassword: "Clave2026!", newPassword: "Clave2026!" }))).code).toBe("DATOS_INVALIDOS");
  });

  it("una cuenta de mostrador (solo PIN) no tiene contraseña", async () => {
    useToken((await run(api.login("u2", "1111"))).token);
    expect((await rejects(api.changePassword({ currentPassword: "x", newPassword: "NuevaClave99" }))).code).toBe("SIN_PERMISO");
  });

  it("cambia la contraseña: la vieja deja de servir, la nueva sirve y la auditoría no guarda valores", async () => {
    await loginOwner("Clave2026!");
    await run(api.changePassword({ currentPassword: "Clave2026!", newPassword: "NuevaClave99" }));
    expect((await rejects(api.loginOwner(OWNER, "Clave2026!"))).code).toBe("CREDENCIALES_INVALIDAS");
    await loginOwner("NuevaClave99");
    const day = (t: number) => new Date(t).toLocaleDateString("en-CA");
    const log: Page<AuditEntry> = await run(api.listAudit({ from: day(Date.now() - 86_400_000), to: day(Date.now() + 86_400_000), action: "contrasena_cambiada", pageSize: 20 }));
    expect(log.total).toBe(1);
    expect(JSON.stringify(log.items)).not.toMatch(/Clave2026|NuevaClave99/);
  });
});
