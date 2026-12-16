import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight } from "lucide-react";
import { useCurrentSubscription, useUsageCounts } from "@/lib/queries";
import { cn } from "@/lib/utils";

const WARN_THRESHOLD = 0.8; // 80% of limit triggers warning

function pct(used: number, max: number) {
  if (!max || max <= 0) return 0;
  return Math.min(1, used / max);
}

function formatLimit(max: number) {
  if (max >= 100000) return "Ilimitado";
  return max.toLocaleString("pt-BR");
}

function UsageBar({ label, used, max }: { label: string; used: number; max: number }) {
  const ratio = pct(used, max);
  const warn = ratio >= WARN_THRESHOLD && max < 100000;
  const danger = ratio >= 1 && max < 100000;
  const barColor = danger ? "bg-destructive" : warn ? "bg-warning" : "bg-primary";
  return (
    <div>
      <div className="flex items-center justify-between text-[12.5px]">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn("num font-medium", danger ? "text-destructive" : warn ? "text-warning" : "text-foreground")}>
          {used.toLocaleString("pt-BR")} / {formatLimit(max)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn("h-full rounded-full transition-all", barColor)}
          style={{ width: `${Math.max(2, ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}

export function SubscriptionCard() {
  const sub = useCurrentSubscription();
  const usage = useUsageCounts();

  const plan = sub.data?.plan;
  const subscription = sub.data?.subscription;
  const u = usage.data ?? { properties: 0, users: 0, licenses: 0 };

  const limits = plan
    ? [
        { label: "Imóveis", used: u.properties, max: plan.max_properties },
        { label: "Usuários", used: u.users, max: plan.max_users },
        { label: "Licenças", used: u.licenses, max: plan.max_licenses },
      ]
    : [];

  const nearLimit = plan
    ? limits.some((l) => l.max < 100000 && pct(l.used, l.max) >= WARN_THRESHOLD)
    : false;

  const isTrial = subscription?.status === "trial";
  const isLifetime = subscription?.status === "vitalicio";
  const expiresInDays = subscription?.expires_at
    ? Math.ceil((new Date(subscription.expires_at).getTime() - Date.now()) / 86400000)
    : null;

  return (
    <section aria-label="Plano e uso" className="rounded-xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[12.5px] text-muted-foreground">Plano atual</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <span className="font-display text-[17px] font-semibold">
              {sub.isLoading ? "–" : plan?.name ?? "Sem plano"}
            </span>
            {isTrial && (
              <span className="rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[11.5px] font-medium text-info">
                Teste grátis
              </span>
            )}
            {isLifetime && (
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11.5px] font-medium text-primary">
                Vitalício
              </span>
            )}
          </div>
          {isTrial && expiresInDays !== null && (
            <div className="mt-0.5 text-[12px] text-muted-foreground">
              {expiresInDays > 0
                ? `Termina em ${expiresInDays} dia${expiresInDays === 1 ? "" : "s"}`
                : "Teste encerrado"}
            </div>
          )}
          {isLifetime && <div className="mt-0.5 text-[12px] text-muted-foreground">Acesso vitalício concedido</div>}
        </div>
        <Link
          to="/precos"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[12.5px] font-medium text-primary hover:bg-accent"
        >
          Ver planos <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {plan && (
        <div className="mt-4 space-y-3">
          {limits.map((l) => (
            <UsageBar key={l.label} label={l.label} used={l.used} max={l.max} />
          ))}
        </div>
      )}

      {nearLimit && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-[12.5px] text-foreground">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
          <span>Você está perto do limite do plano. Faça upgrade para não interromper o trabalho da equipe.</span>
        </div>
      )}
    </section>
  );
}
