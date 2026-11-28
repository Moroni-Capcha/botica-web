/**
 * Texto del código QR de un comprobante electrónico (formato SUNAT) y hash de demostración.
 * Reglas puras: el backend arma el mismo texto con el mismo orden y los mismos redondeos.
 *
 * Formato: `RUC|tipo|serie|numero|IGV|total|fecha|tipoDocCliente|docCliente|`
 * - tipo: 01 factura, 03 boleta, 07 nota de crédito.
 * - serie y número son las dos partes del número del comprobante (B001-000123 -> B001|000123).
 * - IGV y total con 2 decimales; fecha YYYY-MM-DD en hora de Lima.
 * - tipo de documento del cliente: 6 RUC, 1 DNI, `-` cuando no hay documento.
 */
import { limaDay } from "./account";
import { round2 } from "./pharmacy";

export type SunatQrKind = "factura" | "boleta" | "nota_credito";

export const SUNAT_DOC_CODE: Record<SunatQrKind, string> = { factura: "01", boleta: "03", nota_credito: "07" };

export interface SunatQrInput {
  /** RUC de la botica (11 dígitos). */
  ruc: string;
  kind: SunatQrKind;
  /** Número completo, con guion: "B001-000123". */
  number: string;
  igv: number;
  total: number;
  /** Instante de emisión (ISO). */
  issuedAt: string;
  /** DNI (8 dígitos) o RUC (11) del cliente; vacío si no se pidió documento. */
  customerDocId?: string | null;
}

/** Tipo de documento del cliente según su largo: 6 RUC, 1 DNI, `-` sin documento. */
export function customerDocType(doc: string | null | undefined): "6" | "1" | "-" {
  const d = (doc ?? "").trim();
  if (/^\d{11}$/.test(d)) return "6";
  if (/^\d{8}$/.test(d)) return "1";
  return "-";
}

const money = (n: number): string => round2(n).toFixed(2);

export function buildSunatQr(i: SunatQrInput): string {
  const [serie = "", numero = ""] = i.number.split("-");
  const type = customerDocType(i.customerDocId);
  const doc = type === "-" ? "-" : (i.customerDocId ?? "").trim();
  return [i.ruc, SUNAT_DOC_CODE[i.kind], serie, numero, money(i.igv), money(i.total), limaDay(Date.parse(i.issuedAt)), type, doc].join("|") + "|";
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Hash de demostración para el modo de prueba: 20 bytes (como un SHA-1) en base64, o sea 28 caracteres que
 * terminan en "=". Es determinístico: el mismo número da siempre el mismo valor. No es un DigestValue real.
 */
export function demoDigest(seed: string): string {
  const bytes: number[] = [];
  let h = 0x811c9dc5;
  for (let round = 0; bytes.length < 20; round++) {
    for (const ch of `${round}:${seed}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    for (let k = 0; k < 4 && bytes.length < 20; k++) bytes.push((h >>> (8 * k)) & 0xff);
  }
  let out = "";
  for (let p = 0; p < 20; p += 3) {
    const a = bytes[p] ?? 0, b = bytes[p + 1] ?? 0, c = bytes[p + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (p + 1 < 20 ? B64[(n >> 6) & 63]! : "=") + (p + 2 < 20 ? B64[n & 63]! : "=");
  }
  return out;
}
