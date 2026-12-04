/**
 * Facturación electrónica de la botica (reglas puras, se prueban con Vitest).
 * El RUC sale de los datos de la botica; el resto lo escribe el administrador. El backend valida lo mismo.
 */
import type { BillingEnvironment, BillingSettingsRequest, Pharmacy } from "@/lib/api/types";
import { isValidRuc } from "./pharmacy";
import { type Errors, hasErrors } from "./settings";

export const BILLING_ENVIRONMENTS: BillingEnvironment[] = ["beta", "production"];

export const isValidUbigeo = (s: string) => /^\d{6}$/.test(s.trim());

export const isCertificateName = (name: string) => /\.(pfx|p12)$/i.test(name.trim());

/** Texto base64 no vacío que se puede decodificar (acepta saltos de línea). */
export function isBase64(s: string): boolean {
  const t = s.replace(/\s+/g, "");
  if (!t || t.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return false;
  try {
    return atob(t).length > 0;
  } catch {
    return false;
  }
}

/** Aviso cuando faltan los datos de la botica que la facturación necesita (el RUC); null si todo está listo. */
export function missingPharmacyData(p: Pick<Pharmacy, "ruc">): string | null {
  return isValidRuc(p.ruc.trim()) ? null : "Primero completa el RUC de tu botica en Ajustes > Botica.";
}

export type BillingErrors = Errors<BillingSettingsRequest & { certificateFile: string; pharmacy: string }>;

/** Errores por campo, en español claro. `certificate` cubre el archivo; `pharmacy` el RUC que falta en Ajustes > Botica. */
export function billingErrors(input: BillingSettingsRequest, pharmacy: Pick<Pharmacy, "ruc">): BillingErrors {
  const e: BillingErrors = {};
  const missing = missingPharmacyData(pharmacy);
  if (missing) e.pharmacy = missing;
  if (!isValidUbigeo(input.ubigeo)) e.ubigeo = "El ubigeo tiene 6 números.";
  const user = input.solUser.trim();
  if (user.length < 3 || user.length > 20) e.solUser = "El usuario SOL tiene entre 3 y 20 caracteres.";
  if (!input.solPassword || input.solPassword.length > 50) e.solPassword = "Escribe la clave SOL (hasta 50 caracteres).";
  if (!isCertificateName(input.certificate.name)) e.certificate = "El certificado debe ser un archivo .pfx o .p12.";
  else if (!isBase64(input.certificate.base64)) e.certificate = "No se pudo leer el certificado. Elige el archivo otra vez.";
  if (!input.certificatePassword || input.certificatePassword.length > 100) e.certificatePassword = "Escribe la contraseña del certificado (hasta 100 caracteres).";
  if (!BILLING_ENVIRONMENTS.includes(input.environment)) e.environment = "Elige si es de pruebas o de producción.";
  return e;
}

/** Primer mensaje para mostrar (y para el `message` de `400 DATOS_INVALIDOS`); null si todo está bien. */
export function firstBillingError(input: BillingSettingsRequest, pharmacy: Pick<Pharmacy, "ruc">): string | null {
  const e = billingErrors(input, pharmacy);
  return hasErrors(e) ? Object.values(e)[0]! : null;
}
