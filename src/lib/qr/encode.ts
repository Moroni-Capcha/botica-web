/**
 * Codificador de códigos QR propio (sin dependencias), ISO/IEC 18004.
 *
 * Alcance: modo byte (UTF-8), corrección de errores nivel M, versiones 1 a 10 (hasta 213 bytes), elige la
 * versión más chica donde cabe el texto y la máscara con menor penalización.
 *
 * Qué se verificó y cómo (ver `encode.test.ts` y `reed-solomon.test.ts`):
 * - Tablas de GF(256) y síndromes del código completo (todos cero) en cada versión.
 * - Bits de formato (BCH 15,5 + máscara 0x5412) contra la tabla publicada del nivel M, y bits de versión (BCH 18,6).
 * - Posición de buscadores, temporización, alineación y módulo oscuro; tamaño 21 + 4·(v-1).
 * - Capacidad en bytes por versión (14, 26, 42, 62, 84, 106, 122, 152, 180, 213).
 * - Matrices completas comparadas módulo a módulo con la salida de un codificador de referencia independiente
 *   (la librería Python `segno`, con la misma máscara) para varias versiones, y lectura de las matrices
 *   generadas por aquí con el decodificador `zxing-cpp` (corrida manual, fuera del repositorio: no es dependencia):
 *   24 textos (versiones 1 a 10, ASCII y UTF-8) se leen de vuelta idénticos, y el puntaje de penalización coincide
 *   con el evaluador de `segno` sobre esas 24 matrices. La máscara elegida puede diferir de la de otros codificadores
 *   cuando segno la evalúa distinto; cualquiera de las 8 produce un símbolo válido.
 * - No incluye otros modos (numérico, alfanumérico, kanji), otros niveles de corrección ni versiones 11 a 40.
 */
import { rsRemainder } from "./reed-solomon";

export const MIN_VERSION = 1;
export const MAX_VERSION = 10;

/** Palabras de corrección por bloque y cantidad de bloques, nivel M, versiones 1..10. */
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26] as const;
const NUM_BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5] as const;

/** Centros de los patrones de alineación por versión. */
const ALIGNMENT: readonly (readonly number[])[] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** Bits del nivel M en la información de formato. */
const EC_LEVEL_M_BITS = 0b00;

export const sizeOf = (version: number): number => 17 + 4 * version;

/** Módulos que llevan datos (sin los de función), en bits. */
export function rawDataModules(version: number): number {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}

/** Palabras de datos (sin corrección) que caben en la versión. */
export const dataCodewords = (version: number): number => Math.floor(rawDataModules(version) / 8) - ECC_PER_BLOCK[version - 1]! * NUM_BLOCKS[version - 1]!;

const countBits = (version: number): number => (version <= 9 ? 8 : 16);

/** Bytes UTF-8 máximos de la versión en modo byte, nivel M. */
export const byteCapacity = (version: number): number => Math.floor((dataCodewords(version) * 8 - 4 - countBits(version)) / 8);

const bit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0;

/** Los 15 bits de formato ya con la máscara 0x5412: nivel (2 bits) + máscara (3 bits) + BCH(15,5). */
export function formatBits(mask: number): number {
  const data = (EC_LEVEL_M_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** Los 18 bits de versión (solo versiones 7 o más): versión (6 bits) + BCH(18,6). */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

/* ------------------------------ Datos ------------------------------ */

/** Palabras de datos: modo byte, largo, bytes, terminador y relleno 0xEC/0x11. */
export function buildDataCodewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  for (const b of bytes) push(b, 8);
  const capacityBits = dataCodewords(version) * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; out.length < dataCodewords(version); pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Reparto en bloques: cuántos son, palabras de corrección de cada uno y palabras de datos de cada bloque (los últimos son 1 más largos). */
export function blockLayout(version: number): { numBlocks: number; eccLen: number; dataLens: number[] } {
  const numBlocks = NUM_BLOCKS[version - 1]!;
  const eccLen = ECC_PER_BLOCK[version - 1]!;
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const numShort = numBlocks - (rawCodewords % numBlocks);
  const shortLen = Math.floor(rawCodewords / numBlocks) - eccLen;
  return { numBlocks, eccLen, dataLens: Array.from({ length: numBlocks }, (_, i) => shortLen + (i < numShort ? 0 : 1)) };
}

/** Parte los datos en bloques, agrega la corrección a cada uno e intercala (datos primero, luego corrección). */
export function interleaveBlocks(data: readonly number[], version: number): number[] {
  const { eccLen, dataLens } = blockLayout(version);
  const blocks: number[][] = [];
  const eccs: number[][] = [];
  let k = 0;
  for (const len of dataLens) {
    const dat = data.slice(k, k + len);
    k += len;
    blocks.push(dat);
    eccs.push(rsRemainder(dat, eccLen));
  }
  const out: number[] = [];
  for (let i = 0; i < Math.max(...dataLens); i++) for (const b of blocks) if (i < b.length) out.push(b[i]!);
  for (let i = 0; i < eccLen; i++) for (const e of eccs) out.push(e[i]!);
  return out;
}

/* ------------------------------ Matriz ------------------------------ */

type Grid = boolean[][];

class Matrix {
  readonly size: number;
  readonly modules: Grid;
  readonly isFunction: Grid;

  constructor(readonly version: number) {
    this.size = sizeOf(version);
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.isFunction = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.drawFunctionPatterns();
  }

  /** x = columna, y = fila. */
  private setFunction(x: number, y: number, dark: boolean) {
    this.modules[y]![x] = dark;
    this.isFunction[y]![x] = true;
  }

  private drawFunctionPatterns() {
    const { size, version } = this;
    for (let i = 0; i < size; i++) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(size - 4, 3);
    this.drawFinder(3, size - 4);
    const pos = ALIGNMENT[version - 1]!;
    const n = pos.length;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue; // caen sobre un buscador
        this.drawAlignment(pos[i]!, pos[j]!);
      }
    this.drawFormat(0); // reserva el lugar; se vuelve a dibujar con la máscara elegida
    this.drawVersion();
  }

  private drawFinder(cx: number, cy: number) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && x < this.size && y >= 0 && y < this.size) this.setFunction(x, y, dist !== 2 && dist !== 4);
      }
  }

  private drawAlignment(cx: number, cy: number) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  drawFormat(mask: number) {
    const bits = formatBits(mask);
    const { size } = this;
    for (let i = 0; i <= 5; i++) this.setFunction(8, i, bit(bits, i));
    this.setFunction(8, 7, bit(bits, 6));
    this.setFunction(8, 8, bit(bits, 7));
    this.setFunction(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) this.setFunction(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) this.setFunction(8, size - 15 + i, bit(bits, i));
    this.setFunction(8, size - 8, true); // módulo oscuro fijo
  }

  private drawVersion() {
    if (this.version < 7) return;
    const bits = versionBits(this.version);
    for (let i = 0; i < 18; i++) {
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, bit(bits, i));
      this.setFunction(b, a, bit(bits, i));
    }
  }

  /** Coloca los bits en zigzag, de a dos columnas, de abajo hacia arriba y al revés, saltando la columna 6. */
  drawCodewords(codewords: readonly number[]) {
    const { size } = this;
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++)
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!this.isFunction[y]![x] && i < codewords.length * 8) {
            this.modules[y]![x] = bit(codewords[i >>> 3]!, 7 - (i & 7));
            i++;
          }
        }
    }
  }

  applyMask(mask: number) {
    for (let y = 0; y < this.size; y++)
      for (let x = 0; x < this.size; x++) {
        if (this.isFunction[y]![x] || !maskFn(mask, x, y)) continue;
        this.modules[y]![x] = !this.modules[y]![x];
      }
  }
}

/** Si la máscara invierte el módulo (x = columna, y = fila). */
export function maskFn(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0;
  }
}

/* ------------------------------ Penalización ------------------------------ */

const FINDER_CORE = [1, 0, 1, 1, 1, 0, 1];

/**
 * Las cuatro reglas de la norma (7.8.3): rachas, bloques 2x2, patrón 1:1:3:1:1 y proporción de oscuros.
 * Fuera del símbolo se toma como claro (la zona de silencio), igual que en los codificadores de referencia.
 */
export function penaltyScore(m: Grid): number {
  const n = m.length;
  let score = 0;
  const line = (get: (i: number) => boolean) => {
    // Regla 1: 5 o más iguales seguidos = 3 + (largo - 5).
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // Regla 3: 1011101 con cuatro claros antes o después.
    const dark = (i: number) => i >= 0 && i < n && get(i);
    for (let s = 0; s + 7 <= n; s++) {
      if (!FINDER_CORE.every((v, k) => get(s + k) === (v === 1))) continue;
      const lightBefore = [1, 2, 3, 4].every((k) => !dark(s - k));
      const lightAfter = [0, 1, 2, 3].every((k) => !dark(s + 7 + k));
      if (lightBefore || lightAfter) {
        score += 40;
        s += 6; // sigue después del patrón contado
      }
    }
  };
  for (let y = 0; y < n; y++) line((x) => m[y]![x]!);
  for (let x = 0; x < n; x++) line((y) => m[y]![x]!);
  // Regla 2: cada bloque 2x2 del mismo color suma 3.
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const c = m[y]![x]!;
      if (c === m[y]![x + 1] && c === m[y + 1]![x] && c === m[y + 1]![x + 1]) score += 3;
    }
  // Regla 4: 10 por cada 5 % de distancia al 50 % de módulos oscuros.
  let dark = 0;
  for (const row of m) for (const v of row) if (v) dark++;
  const total = n * n;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

/* ------------------------------ API ------------------------------ */

export interface QrResult {
  version: number;
  mask: number;
  /** true = módulo oscuro. `matrix[fila][columna]`. */
  matrix: boolean[][];
}

/** Arma el QR eligiendo la máscara de menor penalización; `forceMask` fija una (para pruebas). */
export function encodeQrDetailed(text: string, forceMask?: number): QrResult {
  const bytes = new TextEncoder().encode(text);
  let version = MIN_VERSION;
  while (version <= MAX_VERSION && bytes.length > byteCapacity(version)) version++;
  if (version > MAX_VERSION) throw new RangeError(`El texto es muy largo para el QR (${bytes.length} bytes; el máximo es ${byteCapacity(MAX_VERSION)}).`);
  const codewords = interleaveBlocks(buildDataCodewords(bytes, version), version);

  const m = new Matrix(version);
  m.drawCodewords(codewords);
  let best = forceMask ?? 0;
  if (forceMask === undefined) {
    let bestScore = Number.POSITIVE_INFINITY;
    for (let mask = 0; mask < 8; mask++) {
      m.applyMask(mask);
      m.drawFormat(mask);
      const score = penaltyScore(m.modules);
      if (score < bestScore) {
        bestScore = score;
        best = mask;
      }
      m.applyMask(mask); // la máscara es su propia inversa
    }
  }
  m.applyMask(best);
  m.drawFormat(best);
  return { version, mask: best, matrix: m.modules.map((r) => [...r]) };
}

/** Matriz de módulos del QR del texto (true = oscuro). Lanza `RangeError` si no cabe en la versión 10. */
export const encodeQr = (text: string): boolean[][] => encodeQrDetailed(text).matrix;
