/**
 * Estado de la cuenta del cliente (prueba, activa, vencida, suspendida) y módulos del plan.
 * Reglas puras: el backend debería aplicar los mismos casos. Fechas: días locales YYYY-MM-DD (America/Lima).
 */
import type { Account, AccountStatus } from "@/lib/api/types";

const DAY = 86_400_000;

/** Ids de módulo = ids de `src/lib/nav.ts`. */
export const ALL_MODULES = ["panel", "pos", "vencimientos", "inventario", "traslados", "compras", "clientes", "caja", "comprobantes", "asistencia", "reportes", "auditoria", "ajustes"] as const;

/** Día local de Lima (YYYY-MM-DD) de un instante. */
export const limaDay = (now: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

const utcDay = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

/** Suspendida = solo lectura: se puede mirar todo, no se escribe nada. */
export const isReadOnly = (status: AccountStatus): boolean => status === "suspended";

/** Días que faltan hasta `trialEndsAt` (0 = termina hoy, negativo = ya pasó). */
export const daysLeft = (trialEndsAt: string, today: string): number => Math.round((utcDay(trialEndsAt) - utcDay(today)) / DAY);

/** Días de gracia después de `renewsAt`: la cuenta avisa (vencida) pero opera; pasados estos días queda suspendida (solo lectura). */
export const GRACE_DAYS = 7;

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * Suma `n` meses de calendario a un día local YYYY-MM-DD. Si el día no existe en el mes de llegada pasa al último día de ese mes
 * (31 de enero + 1 mes = 28 de febrero). Cada suma parte del día que recibe: dos sumas de 1 mes no equivalen siempre a una de 2.
 */
export function addMonthsLima(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  const target = (m - 1) + n;
  const lastDay = new Date(Date.UTC(y, target + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(y, target, Math.min(d, lastDay)));
}

/**
 * Estado a mostrar de una cuenta guardada:
 * - Una prueba que ya pasó su último día cuenta como vencida.
 * - Una cuenta activa con `renewsAt`: activa hasta ese día (incluido); desde el día siguiente, vencida (avisa, opera);
 *   pasados `GRACE_DAYS` días, suspendida (solo lectura). Sin `renewsAt` no vence.
 * - El resto de estados se respeta tal cual.
 */
export function effectiveStatus(account: Pick<Account, "status" | "trialEndsAt" | "renewsAt">, today: string): AccountStatus {
  if (account.status === "trial" && account.trialEndsAt && daysLeft(account.trialEndsAt, today) < 0) return "overdue";
  if (account.status === "active" && account.renewsAt) {
    const late = daysLeft(today, account.renewsAt); // días transcurridos desde renewsAt
    if (late > GRACE_DAYS) return "suspended";
    if (late > 0) return "overdue";
  }
  return account.status;
}

/**
 * Periodo que cubre un pago de `months` meses: parte del más tarde entre la renovación actual y hoy
 * (pagar antes de tiempo suma desde `renewsAt`; pagar tarde, desde hoy). `periodTo` es el nuevo `renewsAt`.
 */
export function renewalAfterPayment(account: Pick<Account, "renewsAt">, months: number, today: string): { periodFrom: string; periodTo: string } {
  const periodFrom = account.renewsAt && account.renewsAt > today ? account.renewsAt : today;
  return { periodFrom, periodTo: addMonthsLima(periodFrom, months) };
}

/** Módulos que puede ver el usuario: los de su rol que además incluye el plan. */
export const allowedModules = (planModules: readonly string[], rolePermissions: readonly string[]): string[] => rolePermissions.filter((m) => planModules.includes(m));

/**
 * ¿El plan incluye este módulo? Sin datos de cuenta (`modules` indefinido) se asume que sí, igual que el menú.
 * Para decidir si se pide algo al servidor usa `modules !== undefined && hasModule(...)`.
 */
export const hasModule = (modules: readonly string[] | undefined, id: string): boolean => !modules || modules.includes(id);

export const STATUS_LABEL: Record<AccountStatus, string> = { trial: "En prueba", active: "Activa", overdue: "Vencida", suspended: "Suspendida" };

export interface AccountNotice {
  tone: "info" | "warn" | "error";
  message: string;
}

/** Suma `n` días a un día local YYYY-MM-DD. */
export const addDaysLima = (day: string, n: number): string => isoDay(utcDay(day) + n * DAY);

/** "4 de diciembre de 2026" para un día local YYYY-MM-DD. */
export const formatDayLong = (day: string): string => new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** Último día para pagar sin pasar a solo lectura: `renewsAt` + `GRACE_DAYS`. */
export const graceDeadline = (renewsAt: string): string => addDaysLima(renewsAt, GRACE_DAYS);

/**
 * Frase de una cuenta que no pagó a tiempo (vencida con gracia o suspendida por falta de pago), o `null`
 * (prueba, activa, o un estado que no viene de un pago vencido: se usan los textos de siempre).
 * Sirve tanto con el estado guardado como con el ya calculado por el servidor.
 */
export function paymentOverdueMessage(account: Pick<Account, "status" | "trialEndsAt" | "renewsAt">, today: string): string | null {
  const { renewsAt } = account;
  if (!renewsAt || account.status === "trial" || daysLeft(today, renewsAt) <= 0) return null;
  const status = effectiveStatus(account, today);
  if (status === "overdue") return `Tu plan venció el ${formatDayLong(renewsAt)}. Paga antes del ${formatDayLong(graceDeadline(renewsAt))} para no pasar a solo lectura.`;
  // Suspendida dentro de los días de gracia = la pausó un operador, no es falta de pago.
  if (status === "suspended" && daysLeft(today, renewsAt) > GRACE_DAYS) return "Tu cuenta está en solo lectura por falta de pago. Paga y Digi!HME la reactiva.";
  return null;
}

/** Aviso a mostrar arriba en toda la app. Una cuenta activa no muestra nada. */
export function accountNotice(account: Pick<Account, "status" | "trialEndsAt" | "renewsAt">, today: string): AccountNotice | null {
  const status = effectiveStatus(account, today);
  const unpaid = paymentOverdueMessage(account, today);
  if (status === "suspended") return { tone: "error", message: unpaid ?? "Tu cuenta está suspendida: puedes mirar todo, pero no registrar cambios (solo lectura)." };
  if (status === "overdue") return { tone: "warn", message: unpaid ?? "Tu plan está vencido. Regulariza el pago para no perder el acceso." };
  if (status === "trial" && account.trialEndsAt) {
    const d = daysLeft(account.trialEndsAt, today);
    return { tone: d <= 3 ? "warn" : "info", message: d === 0 ? "Tu prueba gratis termina hoy." : d === 1 ? "Te queda 1 día de prueba gratis." : `Te quedan ${d} días de prueba gratis.` };
  }
  return null;
}
