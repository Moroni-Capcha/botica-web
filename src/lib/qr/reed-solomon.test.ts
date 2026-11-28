import { describe, expect, it } from "vitest";
import { EXP, LOG, generatorPoly, gfMul, polyEval, rsRemainder } from "./reed-solomon";

describe("tablas de GF(256)", () => {
  it("las potencias de alfa arrancan 1, 2, 4... y se reducen con 0x11D", () => {
    expect([...EXP.slice(0, 9)]).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 0x1d]);
    expect(EXP[255]).toBe(1); // alfa^255 = 1
  });
  it("EXP y LOG son inversas y cubren los 255 valores no nulos", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 255; i++) {
      expect(LOG[EXP[i]!]).toBe(i);
      seen.add(EXP[i]!);
    }
    expect(seen.size).toBe(255);
    expect(seen.has(0)).toBe(false);
  });
  it("la multiplicación respeta 0, 1, conmutatividad, distributividad y el inverso", () => {
    for (const a of [0, 1, 2, 29, 128, 200, 255]) {
      expect(gfMul(a, 0)).toBe(0);
      expect(gfMul(a, 1)).toBe(a);
      for (const b of [3, 17, 91, 254]) {
        expect(gfMul(a, b)).toBe(gfMul(b, a));
        for (const c of [5, 77, 130]) expect(gfMul(a, b ^ c)).toBe(gfMul(a, b) ^ gfMul(a, c));
      }
    }
    for (let a = 1; a < 256; a++) expect(gfMul(a, EXP[255 - LOG[a]!]!)).toBe(1);
  });
});

describe("generador y corrección", () => {
  const logs = (g: number[]) => g.map((c) => LOG[c]);
  it("coincide con los polinomios generadores publicados (grados 7 y 10)", () => {
    expect(logs(generatorPoly(7))).toEqual([87, 229, 146, 149, 238, 102, 21]);
    expect(logs(generatorPoly(10))).toEqual([251, 67, 46, 61, 118, 70, 64, 94, 32, 45]);
  });
  it("da la corrección publicada de 'HELLO WORLD' 1-M", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(rsRemainder(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it("todos los síndromes del código (datos + corrección) son cero", () => {
    for (const eccLen of [7, 10, 16, 18, 22, 24, 26]) {
      const data = Array.from({ length: 40 }, (_, i) => (i * 37 + 11) & 0xff);
      const word = [...data, ...rsRemainder(data, eccLen)];
      for (let i = 0; i < eccLen; i++) expect(polyEval(word, EXP[i]!)).toBe(0);
    }
  });
  it("un byte alterado deja de ser código", () => {
    const data = Array.from({ length: 20 }, (_, i) => i * 3);
    const word = [...data, ...rsRemainder(data, 10)];
    word[4] = word[4]! ^ 0x40;
    expect(polyEval(word, EXP[0]!)).not.toBe(0);
  });
});
