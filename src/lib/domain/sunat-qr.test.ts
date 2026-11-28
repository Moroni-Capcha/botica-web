import { describe, expect, it } from "vitest";
import { buildSunatQr, customerDocType, demoDigest } from "./sunat-qr";

describe("buildSunatQr", () => {
  const base = { ruc: "20609876543", kind: "boleta" as const, number: "B001-000123", igv: 1.53, total: 10, issuedAt: "2026-10-27T09:00:00-05:00", customerDocId: "12345678" };

  it("arma boleta con DNI", () => {
    expect(buildSunatQr(base)).toBe("20609876543|03|B001|000123|1.53|10.00|2026-10-27|1|12345678|");
  });
  it("arma factura con RUC", () => {
    expect(buildSunatQr({ ...base, kind: "factura", number: "F001-000045", customerDocId: "20123456789", igv: 18, total: 118 })).toBe("20609876543|01|F001|000045|18.00|118.00|2026-10-27|6|20123456789|");
  });
  it("nota de crédito usa tipo 07", () => {
    expect(buildSunatQr({ ...base, kind: "nota_credito", number: "BC01-000002" })).toContain("|07|BC01|000002|");
  });
  it("sin documento del cliente pone guiones", () => {
    expect(buildSunatQr({ ...base, customerDocId: "" })).toBe("20609876543|03|B001|000123|1.53|10.00|2026-10-27|-|-|");
    expect(buildSunatQr({ ...base, customerDocId: undefined })).toContain("|-|-|");
  });
  it("la fecha es el día de Lima, no el de UTC", () => {
    expect(buildSunatQr({ ...base, issuedAt: "2026-10-28T02:30:00Z" })).toContain("|2026-10-27|");
  });
  it("redondea a 2 decimales", () => {
    expect(buildSunatQr({ ...base, igv: 0.1 + 0.2, total: 5.005 })).toContain("|0.30|5.01|");
  });
  it("termina en barra vertical", () => {
    expect(buildSunatQr(base).endsWith("|")).toBe(true);
  });
});

describe("customerDocType", () => {
  it("distingue RUC, DNI y nada", () => {
    expect(customerDocType("20123456789")).toBe("6");
    expect(customerDocType("12345678")).toBe("1");
    expect(customerDocType("123")).toBe("-");
    expect(customerDocType(null)).toBe("-");
  });
});

describe("demoDigest", () => {
  it("tiene 28 caracteres base64 y termina en '='", () => {
    expect(demoDigest("B001-000123")).toMatch(/^[A-Za-z0-9+/]{27}=$/);
  });
  it("es determinístico y distinto por número", () => {
    expect(demoDigest("B001-000123")).toBe(demoDigest("B001-000123"));
    expect(demoDigest("B001-000123")).not.toBe(demoDigest("B001-000124"));
  });
});
