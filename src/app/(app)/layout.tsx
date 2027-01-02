"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useSessionStore } from "@/lib/auth/session-store";
import { tokenStore } from "@/lib/api/token";
import { api } from "@/lib/api";
import { notify } from "@/components/ui/toast";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { CommandPalette } from "@/components/layout/command-palette";
import { AppLoading } from "@/components/layout/app-loading";
import { PerfWatch } from "@/components/perf-watch";
import { NAV } from "@/lib/nav";
import { hasModule } from "@/lib/domain/account";
import { useAccount } from "@/lib/queries";
import { PlanLocked } from "@/features/account/plan-locked";
import { AccountBanner } from "@/features/account/account-banner";
import { OfflineSyncManager } from "@/features/offline/sync-manager";
import { ChangePasswordDialog } from "@/features/account/change-password-dialog";

/** Zona protegida: exige sesión y arma el marco (barra lateral, barra superior, navegación móvil). */
export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { session, hydrated, hydrate, signOut } = useSessionStore();
  const [changingPassword, setChangingPassword] = useState(false);
  const modules = useAccount(!!session).data?.modules;

  useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  useEffect(() => {
    if (hydrated && !session) router.replace("/login");
  }, [hydrated, session, router]);

  useEffect(
    () =>
      tokenStore.onExpired(() => {
        signOut();
        notify("Tu sesión terminó. Vuelve a ingresar.", "warn");
      }),
    [signOut],
  );

  if (!hydrated || !session) {
    return <AppLoading />;
  }

  const logout = async () => {
    await api.logout().catch(() => undefined);
    signOut();
    qc.clear();
    router.replace("/login");
  };
  // Solo el dueño ingresa con correo y contraseña; las cuentas de mostrador usan PIN.
  const canChangePassword = session.user.role === "admin";
  const current = NAV.find((n) => pathname.startsWith(n.href));

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-canvas text-fg">
      <Sidebar user={session.user} onLogout={logout} onChangePassword={canChangePassword ? () => setChangingPassword(true) : undefined} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar title={current?.label ?? ""} section={current?.group} user={session.user} onLogout={logout} onChangePassword={canChangePassword ? () => setChangingPassword(true) : undefined} />
        <AccountBanner />
        <main className="min-h-0 flex-1 overflow-y-auto pb-20 md:pb-0">{current && !hasModule(modules, current.id) ? <PlanLocked label={current.label} isAdmin={canChangePassword} /> : children}</main>
      </div>
      <MobileNav user={session.user} />
      <CommandPalette user={session.user} />
      <PerfWatch />
      <OfflineSyncManager />
      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
    </div>
  );
}
