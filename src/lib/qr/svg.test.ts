import { describe, expect, it } from "vitest";
import { encodeQr } from "./encode";
import { qrPath, qrViewSize, QUIET_ZONE } from "./svg";

/** Vuelve a pintar el trazo en una grilla para compararlo con la matriz original. */
function paint(d: string, size: number): boolean[][] {
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  for (const m of d.split("z").filter(Boolean)) {
    const [, x, y, w] = /^M(\d+) (\d+)h(\d+)v1h-\d+$/.exec(m)!.map(Number) as [number, number, number, number];
    for (let i = 0; i < w; i++) grid[y]![x + i] = true;
  }
  return grid;
}

describe("qrPath", () => {
  it("la zona de silencio es de 4 módulos por lado", () => {
    expect(QUIET_ZONE).toBe(4);
    expect(qrViewSize(encodeQr("A"))).toBe(21 + 8);
  });
  it("une los módulos seguidos de una fila en un solo tramo", () => {
    expect(qrPath([[true, true, false, true]])).toBe("M4 4h2v1h-2zM7 4h1v1h-1z");
    expect(qrPath([[false, false]])).toBe("");
  });
  it("dibuja exactamente los módulos oscuros, corridos por la zona de silencio", () => {
    const matrix = encodeQr("20609876543|03|B001|000123|1.46|9.60|2026-10-26|1|40125588|");
    const size = qrViewSize(matrix);
    const grid = paint(qrPath(matrix), size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const inside = x >= QUIET_ZONE && y >= QUIET_ZONE && x < size - QUIET_ZONE && y < size - QUIET_ZONE;
        expect(grid[y]![x]).toBe(inside ? matrix[y - QUIET_ZONE]![x - QUIET_ZONE]! : false);
      }
  });
});
