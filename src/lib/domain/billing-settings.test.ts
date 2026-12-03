import { describe, expect, it } from "vitest";
import type { BillingSettingsRequest } from "@/lib/api/types";
import { billingErrors, firstBillingError, isBase64, isCertificateName, isValidUbigeo, missingPharmacyData } from "./billing-settings";

const ok: BillingSettingsRequest = {
  ubigeo: "150101", solUser: "MODDATOS", solPassword: "clave", certificate: { name: "certificado.pfx", base64: "AQIDBA==" },
  certificatePassword: "secreto", environment: "beta",
};
const pharmacy = { ruc: "20609876543" };

describe("billing-settings", () => {
  it("acepta una solicitud completa", () => {
    expect(billingErrors(ok, pharmacy)).toEqual({});
    expect(firstBillingError(ok, pharmacy)).toBeNull();
  });

  it("pide completar el RUC de la botica primero", () => {
    for (const ruc of ["", "123", "30609876543", "2060987654"]) expect(missingPharmacyData({ ruc })).toMatch(/Ajustes > Botica/);
    expect(missingPharmacyData({ ruc: "10456789012" })).toBeNull();
    expect(missingPharmacyData(pharmacy)).toBeNull();
    expect(Object.keys(billingErrors(ok, { ruc: "" }))).toEqual(["pharmacy"]);
  });

  it("ubigeo de 6 dígitos", () => {
    expect(isValidUbigeo("150101")).toBe(true);
    for (const u of ["", "15010", "1501011", "15O101"]) expect(isValidUbigeo(u)).toBe(false);
    expect(billingErrors({ ...ok, ubigeo: "15" }, pharmacy).ubigeo).toBe("El ubigeo tiene 6 números.");
  });

  it("usuario SOL de 3 a 20 caracteres", () => {
    expect(billingErrors({ ...ok, solUser: "ab" }, pharmacy).solUser).toBeDefined();
    expect(billingErrors({ ...ok, solUser: "a".repeat(21) }, pharmacy).solUser).toBeDefined();
    expect(billingErrors({ ...ok, solUser: "abc" }, pharmacy).solUser).toBeUndefined();
    expect(billingErrors({ ...ok, solUser: "a".repeat(20) }, pharmacy).solUser).toBeUndefined();
  });

  it("el certificado debe ser .pfx o .p12, sin importar mayúsculas", () => {
    expect(isCertificateName("a.pfx") && isCertificateName("A.P12") && isCertificateName("x.PfX")).toBe(true);
    for (const n of ["a.pem", "a.pfx.txt", "pfx", ""]) expect(isCertificateName(n)).toBe(false);
    expect(billingErrors({ ...ok, certificate: { name: "a.pem", base64: "AQIDBA==" } }, pharmacy).certificate).toBe("El certificado debe ser un archivo .pfx o .p12.");
  });

  it("el contenido del certificado debe ser base64 legible", () => {
    expect(isBase64("AQIDBA==")).toBe(true);
    expect(isBase64("AQID\nBA==")).toBe(true);
    for (const b of ["", "   ", "no es base64!", "AQI", "AQIDBA=x"]) expect(isBase64(b)).toBe(false);
    expect(billingErrors({ ...ok, certificate: { name: "a.p12", base64: "" } }, pharmacy).certificate).toMatch(/No se pudo leer/);
  });

  it("claves y contraseñas obligatorias, con tope", () => {
    expect(billingErrors({ ...ok, solPassword: "" }, pharmacy).solPassword).toBeDefined();
    expect(billingErrors({ ...ok, solPassword: "x".repeat(51) }, pharmacy).solPassword).toBeDefined();
    expect(billingErrors({ ...ok, certificatePassword: "" }, pharmacy).certificatePassword).toBeDefined();
    expect(billingErrors({ ...ok, certificatePassword: "x".repeat(101) }, pharmacy).certificatePassword).toBeDefined();
    expect(billingErrors({ ...ok, certificatePassword: "x".repeat(100) }, pharmacy).certificatePassword).toBeUndefined();
  });

  it("el ambiente es beta o production", () => {
    expect(billingErrors({ ...ok, environment: "production" }, pharmacy)).toEqual({});
    expect(billingErrors({ ...ok, environment: "test" as never }, pharmacy).environment).toBeDefined();
  });

  it("el primer mensaje respeta el orden de los campos", () => {
    expect(firstBillingError({ ...ok, ubigeo: "1", solUser: "" }, { ruc: "" })).toMatch(/Ajustes > Botica/);
    expect(firstBillingError({ ...ok, ubigeo: "1", solUser: "" }, pharmacy)).toBe("El ubigeo tiene 6 números.");
  });
});
