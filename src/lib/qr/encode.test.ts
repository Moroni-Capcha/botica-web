import { describe, expect, it } from "vitest";
import { blockLayout, buildDataCodewords, byteCapacity, dataCodewords, encodeQr, encodeQrDetailed, formatBits, interleaveBlocks, MAX_VERSION, penaltyScore, rawDataModules, sizeOf, versionBits } from "./encode";
import { KNOWN_ANSWERS } from "./known-answers";
import { EXP, polyEval } from "./reed-solomon";

const bits = (n: number, len: number) => n.toString(2).padStart(len, "0");
const text = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(33 + ((i * 7) % 90))).join("");
const VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("bits de formato y de versión", () => {
  it("nivel M, máscaras 0 a 7: valores finales de la tabla publicada", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((m) => bits(formatBits(m), 15))).toEqual([
      "101010000010010", "101000100100101", "101111001111100", "101101101001011",
      "100010111111001", "100000011001110", "100111110010111", "100101010100000",
    ]);
  });
  it("versiones 7 a 10: valores de la tabla publicada (BCH 18,6)", () => {
    expect([7, 8, 9, 10].map((v) => bits(versionBits(v), 18))).toEqual(["000111110010010100", "001000010110111100", "001001101010011001", "001010010011010011"]);
  });
});

describe("tamaños y capacidades", () => {
  it("lado = 21 + 4·(versión - 1)", () => {
    for (const v of VERSIONS) expect(sizeOf(v)).toBe(21 + 4 * (v - 1));
  });
  it("módulos de datos por versión (tabla de la norma)", () => {
    expect(VERSIONS.map(rawDataModules)).toEqual([208, 359, 567, 807, 1079, 1383, 1568, 1936, 2336, 2768]);
  });
  it("palabras de datos y bytes por versión, nivel M, modo byte", () => {
    expect(VERSIONS.map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108, 124, 154, 182, 216]);
    expect(VERSIONS.map(byteCapacity)).toEqual([14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
  });
  it("elige la versión más chica donde cabe y falla pasada la capacidad", () => {
    let prev = 0;
    for (const v of VERSIONS) {
      expect(encodeQrDetailed(text(byteCapacity(v))).version).toBe(v);
      if (v > 1) expect(encodeQrDetailed(text(prev + 1)).version).toBe(v);
      prev = byteCapacity(v);
    }
    expect(() => encodeQr(text(214))).toThrow(RangeError);
  });
  it("cuenta bytes UTF-8, no letras", () => {
    expect(encodeQrDetailed("ñ".repeat(7)).version).toBe(1); // 14 bytes
    expect(encodeQrDetailed("ñ".repeat(8)).version).toBe(2); // 16 bytes
  });
});

describe("palabras de datos y corrección", () => {
  it("arma modo byte, largo, bytes, terminador y relleno 0xEC / 0x11", () => {
    const hex = buildDataCodewords(new TextEncoder().encode("HELLO"), 1).map((b) => b.toString(16).padStart(2, "0")).join(" ");
    expect(hex).toBe("40 54 84 54 c4 c4 f0 ec 11 ec 11 ec 11 ec 11 ec");
  });
  it("versión 10 usa 16 bits de largo", () => {
    const cw = buildDataCodewords(new TextEncoder().encode(text(200)), 10);
    // 0100 | 0000 0000 1100 1000 | ...  -> 40 0c 8x
    expect(cw[0]).toBe(0x40);
    expect(cw[1]).toBe(0x0c);
    expect(cw[2]! >> 4).toBe(0x8);
    expect(cw).toHaveLength(dataCodewords(10));
  });
  it("cada bloque desintercalado tiene todos los síndromes en cero (versiones 1 a 10)", () => {
    for (const v of VERSIONS) {
      const { numBlocks, eccLen, dataLens } = blockLayout(v);
      expect(dataLens.reduce((a, b) => a + b, 0)).toBe(dataCodewords(v));
      const data = buildDataCodewords(new TextEncoder().encode(text(byteCapacity(v))), v);
      const stream = interleaveBlocks(data, v);
      expect(stream).toHaveLength(dataCodewords(v) + numBlocks * eccLen);
      // Desintercalar: primero los datos columna a columna, luego la corrección.
      const blocks: number[][] = dataLens.map(() => []);
      let k = 0;
      for (let i = 0; i < Math.max(...dataLens); i++) dataLens.forEach((len, b) => { if (i < len) blocks[b]!.push(stream[k++]!); });
      for (let i = 0; i < eccLen; i++) for (const b of blocks) b.push(stream[k++]!);
      expect(k).toBe(stream.length);
      let start = 0;
      blocks.forEach((b, i) => {
        expect(b.slice(0, dataLens[i])).toEqual(data.slice(start, start + dataLens[i]!));
        start += dataLens[i]!;
        for (let s = 0; s < eccLen; s++) expect(polyEval(b, EXP[s]!)).toBe(0);
      });
    }
  });
});

describe("estructura de la matriz", () => {
  const sunat = "20609876543|03|B001|000123|1.46|9.60|2026-10-26|1|40125588|";
  const { version, mask, matrix: m } = encodeQrDetailed(sunat);
  const n = m.length;

  it("es cuadrada del tamaño de su versión", () => {
    expect(n).toBe(sizeOf(version));
    expect(version).toBe(4); // 60 bytes
    for (const row of m) expect(row).toHaveLength(n);
  });
  it("tiene los tres buscadores con su separador claro", () => {
    for (const [ox, oy] of [[0, 0], [n - 7, 0], [0, n - 7]] as const)
      for (let y = 0; y < 7; y++)
        for (let x = 0; x < 7; x++) {
          const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
          expect(m[oy + y]![ox + x]).toBe(ring !== 2);
        }
    for (let i = 0; i < 8; i++) {
      expect(m[7]![i]).toBe(false);
      expect(m[i]![7]).toBe(false);
      expect(m[7]![n - 1 - i]).toBe(false);
      expect(m[i]![n - 8]).toBe(false);
      expect(m[n - 8]![i]).toBe(false);
      expect(m[n - 1 - i]![7]).toBe(false);
    }
  });
  it("tiene la temporización alternada en la fila y la columna 6", () => {
    for (let i = 8; i < n - 8; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
  });
  it("tiene el módulo oscuro fijo y el patrón de alineación", () => {
    expect(m[n - 8]![8]).toBe(true);
    const c = 26; // versión 4: centro (26, 26)
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) expect(m[c + dy]![c + dx]).toBe(Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  });
  it("repite los bits de formato en las dos copias", () => {
    const f = formatBits(mask);
    const b = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) expect(m[i]![8]).toBe(b(i));
    expect(m[7]![8]).toBe(b(6));
    expect(m[8]![8]).toBe(b(7));
    expect(m[8]![7]).toBe(b(8));
    for (let i = 9; i < 15; i++) expect(m[8]![14 - i]).toBe(b(i));
    for (let i = 0; i < 8; i++) expect(m[8]![n - 1 - i]).toBe(b(i));
    for (let i = 8; i < 15; i++) expect(m[n - 15 + i]![8]).toBe(b(i));
  });
  it("trae los bits de versión (dos copias) desde la versión 7", () => {
    const r = encodeQrDetailed(text(122)); // versión 7
    expect(r.version).toBe(7);
    const size = r.matrix.length;
    const v = versionBits(7);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), bb = Math.floor(i / 3);
      expect(r.matrix[bb]![a]).toBe(((v >>> i) & 1) === 1);
      expect(r.matrix[a]![bb]).toBe(((v >>> i) & 1) === 1);
    }
  });
  it("es determinístico y elige una máscara válida", () => {
    expect(encodeQr(sunat)).toEqual(m);
    expect(mask).toBeGreaterThanOrEqual(0);
    expect(mask).toBeLessThan(8);
  });
  it("otra máscara da otro dibujo; otro texto, otra matriz", () => {
    expect(encodeQrDetailed(sunat, 0).matrix).not.toEqual(encodeQrDetailed(sunat, 5).matrix);
    expect(encodeQr("A")).not.toEqual(encodeQr("B"));
  });
});

describe("matrices de referencia (codificador independiente)", () => {
  for (const k of KNOWN_ANSWERS)
    it(`versión ${k.version}, ${new TextEncoder().encode(k.text).length} bytes: coincide módulo a módulo`, () => {
      // La máscara elegida puede variar entre codificadores; se compara con la misma máscara.
      const forced = encodeQrDetailed(k.text, k.mask);
      expect(forced.version).toBe(k.version);
      expect(forced.matrix.map((r) => r.map((v) => (v ? "#" : ".")).join(""))).toEqual(k.rows);
      // La máscara que elige este codificador es la de menor penalización de las ocho.
      const best = penaltyScore(encodeQrDetailed(k.text).matrix);
      for (let mask = 0; mask < 8; mask++) expect(best).toBeLessThanOrEqual(penaltyScore(encodeQrDetailed(k.text, mask).matrix));
    });
});
