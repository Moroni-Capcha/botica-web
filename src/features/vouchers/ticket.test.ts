import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ElectronicProof } from "./ticket";

const html = (props: { qr?: string | null; hash?: string | null }) => renderToStaticMarkup(createElement(ElectronicProof, { number: "B001-000123", ...props }));

describe("ElectronicProof (QR y hash del ticket)", () => {
  const qr = "20609876543|03|B001|000123|1.46|9.60|2026-10-26|1|40125588|";
  const hash = "Zk3q0v1m0o7dX1y2cW9sT4pQe8A=";

  it("sin qr ni hash no imprime nada", () => {
    expect(html({})).toBe("");
    expect(html({ qr: null, hash: null })).toBe("");
  });
  it("con los dos imprime el QR (SVG con descripción) y la línea Hash", () => {
    const out = html({ qr, hash });
    expect(out).toContain("<svg");
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-label="Código QR del comprobante B001-000123"');
    expect(out).toContain('shape-rendering="crispEdges"');
    expect(out).toContain("ticket-qr");
    expect(out).toContain(`Hash: ${hash}`);
  });
  it("expone la cantidad de módulos para dimensionarlo por módulo (versión 4 = 33 + 8 de zona de silencio)", () => {
    expect(html({ qr })).toMatch(/style="--qr-modules:\d+"/);
    expect(html({ qr })).toContain('viewBox="0 0 41 41"');
    expect(html({ qr })).toContain("--qr-modules:41");
  });
  it("con solo el hash no dibuja QR, y con solo el QR no escribe Hash", () => {
    expect(html({ hash })).not.toContain("<svg");
    expect(html({ hash })).toContain("Hash:");
    expect(html({ qr })).toContain("<svg");
    expect(html({ qr })).not.toContain("Hash:");
  });
});
