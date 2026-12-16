import { Link } from "@tanstack/react-router";
import { Check, Circle } from "lucide-react";
import { useOnboardingProgress } from "@/lib/trial";
import { cn } from "@/lib/utils";

export function OnboardingChecklist() {
  const progress = useOnboardingProgress();
  const data = progress.data;
  if (!data) return null;

  const steps = [
    { key: "has_created_client" as const, label: "Cadastrar um cliente", to: "/clientes" },
    { key: "has_created_property" as const, label: "Salvar um imóvel na carteira", to: "/mapa" },
    { key: "has_run_diagnosis" as const, label: "Rodar o diagnóstico do imóvel", to: "/mapa" },
    { key: "has_generated_report" as const, label: "Gerar a ficha em PDF", to: "/mapa" },
  ];

  const completed = steps.filter((s) => data[s.key]).length;
  const total = steps.length;
  if (completed === total) return null; // ocultar quando 100%

  const pct = Math.round((completed / total) * 100);

  return (
    <section aria-label="Primeiros passos" className="rounded-xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-center justify-between">
        <h2 className="text-[14.5px] font-semibold">Primeiros passos</h2>
        <span className="num text-[12.5px] text-muted-foreground">
          {completed} de {total}
        </span>
      </div>
      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Progresso dos primeiros passos"
      >
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(4, pct)}%` }} />
      </div>
      <ol className="mt-3 space-y-0.5">
        {steps.map((s) => {
          const done = Boolean(data[s.key]);
          return (
            <li key={s.key}>
              <Link
                to={s.to}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13.5px] transition-colors",
                  done ? "text-muted-foreground" : "hover:bg-accent"
                )}
              >
                {done ? (
                  <span className="grid h-4 w-4 place-items-center rounded-full bg-success text-success-foreground">
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </span>
                ) : (
                  <Circle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                )}
                <span className={cn(done && "line-through decoration-muted-foreground/50")}>{s.label}</span>
                <span className="sr-only">{done ? "(concluído)" : "(pendente)"}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
