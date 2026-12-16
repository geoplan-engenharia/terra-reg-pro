import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight } from "lucide-react";
import { useCurrentSubscription, useUsageCounts } from "@/lib/queries";

type Resource = "properties" | "users" | "licenses";

const LABELS: Record<Resource, { name: string; key: "max_properties" | "max_users" | "max_licenses" }> = {
  properties: { name: "imóveis", key: "max_properties" },
  users: { name: "usuários", key: "max_users" },
  licenses: { name: "licenças", key: "max_licenses" },
};

export function PlanLimitNotice({ resource }: { resource: Resource }) {
  const sub = useCurrentSubscription();
  const usage = useUsageCounts();

  const plan = sub.data?.plan;
  const u = usage.data;
  if (!plan || !u) return null;

  const label = LABELS[resource];
  const max = plan[label.key];
  const used = u[resource];

  if (max >= 100000) return null; // unlimited
  if (used < max) return null;

  return (
    <div role="status" className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 p-3 text-[12.5px] text-foreground">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="flex-1">
        <div className="font-medium">
          Você atingiu o limite de {label.name} do plano atual ({used}/{max}).
        </div>
        <div className="mt-0.5 text-muted-foreground">
          Por enquanto a ação continua liberada, mas considere fazer upgrade.
        </div>
      </div>
      <Link
        to="/precos"
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-[12px] font-medium text-foreground hover:bg-accent"
      >
        Ver planos <ArrowUpRight className="h-3 w-3" />
      </Link>
    </div>
  );
}
