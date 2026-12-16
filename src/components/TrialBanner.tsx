import { Link } from "@tanstack/react-router";
import { Clock, AlertTriangle, Ban } from "lucide-react";
import { useTrialStatus } from "@/lib/trial";
import { cn } from "@/lib/utils";

export function TrialBanner() {
  const trial = useTrialStatus();
  if (!trial.isTrial && !trial.isBlocked) return null;

  let tone: "info" | "warn" | "danger" = "info";
  let Icon = Clock;
  let message = "";
  let cta = "Ver planos";

  const dias = (n: number) => `${n} dia${n === 1 ? "" : "s"}`;

  if (trial.isBlocked) {
    tone = "danger";
    Icon = Ban;
    message = "Seu período de teste terminou. Escolha um plano para continuar consultando e monitorando imóveis.";
    cta = "Escolher plano";
  } else if (trial.daysLeft !== null && trial.daysLeft <= 2) {
    tone = "warn";
    Icon = AlertTriangle;
    message = `Faltam ${dias(trial.daysLeft)} de teste grátis.`;
  } else if (trial.isActiveTrial && trial.daysLeft !== null) {
    tone = "info";
    Icon = Clock;
    message = `Teste grátis: ${dias(trial.daysLeft)} restante${trial.daysLeft === 1 ? "" : "s"}.`;
  } else {
    return null;
  }

  const styles = {
    info: "border-info/25 bg-info/8 text-foreground [--tone:var(--color-info)]",
    warn: "border-warning/30 bg-warning/10 text-foreground [--tone:var(--color-warning)]",
    danger: "border-destructive/30 bg-destructive/10 text-foreground [--tone:var(--color-destructive)]",
  }[tone];

  return (
    <div role="status" className={cn("flex items-center justify-between gap-3 border-b px-4 py-1.5 text-[13px] sm:px-5", styles)}>
      <div className="flex min-w-0 items-center gap-2">
        <Icon className="h-4 w-4 shrink-0 text-[var(--tone)]" aria-hidden="true" />
        <span className="truncate">{message}</span>
      </div>
      <Link
        to="/precos"
        className="inline-flex shrink-0 items-center rounded-md px-2.5 py-1 text-[12.5px] font-semibold text-[var(--tone)] underline-offset-4 hover:underline"
      >
        {cta}
      </Link>
    </div>
  );
}
