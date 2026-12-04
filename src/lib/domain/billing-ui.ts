/**
 * Apoyo de la pantalla de facturación electrónica (reglas puras, se prueban con Vitest):
 * mensajes por código de error y lectura del certificado en base64.
 */
import type { BillingEnvironment } from "@/lib/api/types";

export const ENVIRONMENT_LABEL: Record<BillingEnvironment, string> = { beta: "Pruebas", production: "Producción" };

/** Mensaje claro para el error que devolvió la API al guardar la facturación. */
export function billingSaveMessage(e: unknown): string {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  const message = e instanceof Error ? e.message : "";
  switch (code) {
    case "RUC_EN_USO":
      return "Este RUC ya está registrado en el proveedor de facturación. Escribe a soporte de Digi!HME.";
    case "PROVEEDOR_NO_DISPONIBLE":
      return "No pudimos conectar con el proveedor de facturación. Intenta de nuevo en unos minutos; no se guardó nada.";
    case "SIN_PERMISO":
      return "Solo el administrador puede conectar la facturación electrónica.";
    case "CUENTA_SUSPENDIDA":
      return "Tu cuenta está suspendida (solo lectura). No se pudo guardar el cambio.";
    case "DATOS_INVALIDOS":
      return message || "Revisa los datos de la facturación.";
    default:
      return message || "No se pudo guardar la facturación. Intenta de nuevo.";
  }
}

/** Quita el prefijo `data:...;base64,` que agrega `FileReader.readAsDataURL`. */
export const stripDataUrlPrefix = (url: string): string => url.slice(url.indexOf(",") + 1);

/** Lee un archivo en el navegador y lo devuelve en base64, sin el prefijo del data URL. Nunca guarda ni registra el contenido. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer el certificado. Elige el archivo otra vez."));
    reader.onload = () => {
      const r = reader.result;
      if (typeof r !== "string" || !r.includes(",")) return reject(new Error("No se pudo leer el certificado. Elige el archivo otra vez."));
      resolve(stripDataUrlPrefix(r));
    };
    reader.readAsDataURL(file);
  });
}
