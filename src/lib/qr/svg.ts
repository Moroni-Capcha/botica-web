/** Zona de silencio obligatoria alrededor del QR, en módulos. */
export const QUIET_ZONE = 4;

/** Lado del dibujo en módulos, con la zona de silencio de ambos lados. */
export const qrViewSize = (matrix: readonly (readonly boolean[])[]): number => matrix.length + 2 * QUIET_ZONE;

/**
 * Trazo SVG de los módulos oscuros: un rectángulo por cada tramo seguido de una fila, en coordenadas de módulo
 * (cada módulo mide 1 x 1) y ya desplazado por la zona de silencio.
 */
export function qrPath(matrix: readonly (readonly boolean[])[]): string {
  const parts: string[] = [];
  matrix.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start + QUIET_ZONE} ${y + QUIET_ZONE}h${x - start}v1h-${x - start}z`);
    }
  });
  return parts.join("");
}
