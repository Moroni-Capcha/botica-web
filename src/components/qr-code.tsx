"use client";

import { useMemo } from "react";
import { encodeQr } from "@/lib/qr/encode";
import { qrPath, qrViewSize } from "@/lib/qr/svg";

/**
 * Código QR como SVG: negro sobre blanco, con zona de silencio de 4 módulos y bordes nítidos.
 * El tamaño lo da quien lo usa (`className`, por ejemplo `w-32`); el alto sigue al ancho.
 * Si el texto no cabe en el QR no dibuja nada.
 */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const drawing = useMemo(() => {
    try {
      const matrix = encodeQr(value);
      return { size: qrViewSize(matrix), d: qrPath(matrix) };
    } catch {
      return null;
    }
  }, [value]);
  if (!drawing) return null;
  const { size, d } = drawing;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
