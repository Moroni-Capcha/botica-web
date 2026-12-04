import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { billingSaveMessage, fileToBase64, stripDataUrlPrefix } from "./billing-ui";

describe("billingSaveMessage", () => {
  const err = (code: string, message = "msg del servidor", status = 400) => new ApiError({ code, message }, status);

  it("traduce los códigos conocidos", () => {
    expect(billingSaveMessage(err("RUC_EN_USO"))).toBe("Este RUC ya está registrado en el proveedor de facturación. Escribe a soporte de Digi!HME.");
    expect(billingSaveMessage(err("PROVEEDOR_NO_DISPONIBLE", "x", 503))).toBe("No pudimos conectar con el proveedor de facturación. Intenta de nuevo en unos minutos; no se guardó nada.");
    expect(billingSaveMessage(err("SIN_PERMISO"))).toMatch(/administrador/);
    expect(billingSaveMessage(err("CUENTA_SUSPENDIDA"))).toMatch(/suspendida/);
  });

  it("DATOS_INVALIDOS muestra el mensaje del servidor", () => {
    expect(billingSaveMessage(err("DATOS_INVALIDOS", "La contraseña del certificado no es correcta."))).toBe("La contraseña del certificado no es correcta.");
  });

  it("código desconocido o error cualquiera usa el mensaje o uno genérico", () => {
    expect(billingSaveMessage(err("OTRO", "algo pasó"))).toBe("algo pasó");
    expect(billingSaveMessage(new Error("sin red"))).toBe("sin red");
    expect(billingSaveMessage(undefined)).toMatch(/No se pudo guardar/);
  });
});

describe("stripDataUrlPrefix", () => {
  it("quita el prefijo del data URL", () => {
    expect(stripDataUrlPrefix("data:application/x-pkcs12;base64,QUJDRA==")).toBe("QUJDRA==");
  });
});

describe("fileToBase64", () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubReader = (behavior: (r: { onload: () => void; onerror: () => void; result: unknown }) => void) => {
    class FakeReader {
      result: unknown = null;
      onload: () => void = () => {};
      onerror: () => void = () => {};
      readAsDataURL() {
        behavior(this);
      }
    }
    vi.stubGlobal("FileReader", FakeReader);
  };

  it("devuelve solo el base64, sin el prefijo", async () => {
    stubReader((r) => {
      r.result = "data:application/octet-stream;base64,QUJDRA==";
      r.onload();
    });
    await expect(fileToBase64(new Blob(["ABCD"]))).resolves.toBe("QUJDRA==");
  });

  it("falla con un mensaje claro si no se puede leer", async () => {
    stubReader((r) => r.onerror());
    await expect(fileToBase64(new Blob(["x"]))).rejects.toThrow(/No se pudo leer el certificado/);
  });

  it("falla si el resultado no es un data URL", async () => {
    stubReader((r) => {
      r.result = null;
      r.onload();
    });
    await expect(fileToBase64(new Blob(["x"]))).rejects.toThrow(/No se pudo leer/);
  });
});
