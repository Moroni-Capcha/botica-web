import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../contract";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

let api: ApiClient;
let signupKey: string;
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
    const { createMockClient, MOCK_SIGNUP_KEY } = await import("./client");
    signupKey = MOCK_SIGNUP_KEY;
    api = createMockClient();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.removeItem(signupKey);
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
    localStorage.setItem(signupKey, "closed");
    expect(await run(api.getSignupStatus())).toEqual({ enabled: false });
    const err = await run(api.signUp({ ...input, code: "otra-botica", email: "otra@prueba.pe" })).catch((e: unknown) => e as { code: string; status: number });
    expect(err).toMatchObject({ code: "REGISTRO_CERRADO", status: 403 });
    localStorage.removeItem(signupKey);
    expect(await run(api.getSignupStatus())).toEqual({ enabled: true });
    await expect(run(api.resolveBotica("otra-botica"))).rejects.toMatchObject({ code: "BOTICA_NO_ENCONTRADA" });
  });

  it("cerrado por variable de entorno NEXT_PUBLIC_MOCK_SIGNUP", async () => {
    vi.stubEnv("NEXT_PUBLIC_MOCK_SIGNUP", "closed");
    expect(await run(api.getSignupStatus())).toEqual({ enabled: false });
  });
});
