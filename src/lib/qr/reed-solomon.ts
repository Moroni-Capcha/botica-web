/**
 * Aritmética de Reed-Solomon sobre GF(256) para el código QR (ISO/IEC 18004).
 * Polinomio primitivo x^8 + x^4 + x^3 + x^2 + 1 (0x11D) y raíz alfa = 2.
 */

export const GF_POLY = 0x11d;

/** EXP[i] = alfa^i (se repite una vuelta para no tener que reducir el índice) y LOG[EXP[i]] = i. */
export const EXP = new Uint8Array(512);
export const LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= GF_POLY;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
})();

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a]! + LOG[b]!]!;
}

/** Polinomio generador de grado `degree`: producto de (x - alfa^i) para i = 0..degree-1. Coeficientes de mayor a menor grado, sin el 1 inicial. */
export function generatorPoly(degree: number): number[] {
  const g = new Array<number>(degree).fill(0);
  g[degree - 1] = 1; // empieza en el polinomio "1"
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      g[j] = gfMul(g[j]!, root);
      if (j + 1 < degree) g[j] = g[j]! ^ g[j + 1]!;
    }
    root = gfMul(root, 2);
  }
  return g;
}

/** Palabras de corrección: resto de (datos · x^n) entre el generador de grado n. */
export function rsRemainder(data: readonly number[], eccLen: number): number[] {
  const gen = generatorPoly(eccLen);
  const rem = new Array<number>(eccLen).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift()!;
    rem.push(0);
    for (let i = 0; i < eccLen; i++) rem[i] = rem[i]! ^ gfMul(gen[i]!, factor);
  }
  return rem;
}

/** Evalúa un polinomio (mayor grado primero) en `x` por Horner. */
export function polyEval(poly: readonly number[], x: number): number {
  let y = 0;
  for (const c of poly) y = gfMul(y, x) ^ c;
  return y;
}
