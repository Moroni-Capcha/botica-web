import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../contract";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

let api: ApiClient;
const run = <T>(p: Promise<T>): Promise<T> => {
  p.catch(() => undefined);
  return vi.runAllTimersAsync().then(() => p);
};
const input = { boticaName: "Farmacia Prueba", code: "prueba-registro", ownerName: "Luis Mamani", email: "luis@prueba.pe", password: "Clave2026!", plan: "inicio" };

describe("mock: registro público abierto o cerrado", () => {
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

  it("por defecto está abierto y deja registrar", async () => {
    expect(await run(api.getSignupStatus())).toEqual({ enabled: true });
    const s = await run(api.signUp(input));
    expect(s.user.role).toBe("admin");
  });

  it("cerrado: lo dice el estado y signUp responde 403 REGISTRO_CERRADO sin crear nada", async () => {
    localStorage.setItem("bh.mock.signup", "closed");
    expect(await run(api.getSignupStatus())).toEqual({ enabled: false });
    const err = await run(api.signUp({ ...input, code: "otra-botica", email: "otra@prueba.pe" })).catch((e: unknown) => e as { code: string; status: number });
    expect(err).toMatchObject({ code: "REGISTRO_CERRADO", status: 403 });
    localStorage.removeItem("bh.mock.signup");
    expect(await run(api.getSignupStatus())).toEqual({ enabled: true });
    await expect(run(api.resolveBotica("otra-botica"))).rejects.toMatchObject({ code: "BOTICA_NO_ENCONTRADA" });
  });
});
