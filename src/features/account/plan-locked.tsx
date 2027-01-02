import Link from "next/link";
import { Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";

/** Pantalla de un módulo que el plan no incluye (se llega escribiendo la dirección). */
export function PlanLocked({ label, isAdmin }: { label: string; isAdmin: boolean }) {
  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <Card padding="none">
        <Empty icon={Lock} title={`Tu plan no incluye ${label}`}>
          {isAdmin ? (
            <Link href="/ajustes?tab=plan" className="font-semibold underline">
              Ver mi plan
            </Link>
          ) : (
            "Pídele al administrador que revise el plan."
          )}
        </Empty>
      </Card>
    </div>
  );
}
