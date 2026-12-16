import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import {
  useUnifiedAlerts,
  useUpdateUnifiedAlertStatus,
  useProperties,
  type UnifiedAlert,
  type UnifiedAlertCategory,
  type UnifiedAlertStatus,
} from "@/lib/queries";
import { Bell, AlertTriangle, AlertOctagon, Info, Eye, Check, FileText, Map as MapIcon, Leaf, ShieldAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/alertas")({
  head: () => ({ meta: [{ title: "Central de Alertas — GeoTerra" }] }),
  component: Alertas,
});

const CATEGORY_OPTIONS: { value: UnifiedAlertCategory; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "ambiental", label: "Ambiental", Icon: Leaf },
  { value: "fundiario", label: "Fundiário", Icon: ShieldAlert },
  { value: "licenca", label: "Licença", Icon: FileText },
  { value: "monitoramento", label: "Monitoramento", Icon: MapIcon },
];

const SEV_OPTIONS = [
  { value: "alta", label: "Alta" },
  { value: "media", label: "Média" },
  { value: "baixa", label: "Baixa" },
] as const;

const STATUS_OPTIONS: { value: UnifiedAlertStatus; label: string }[] = [
  { value: "novo", label: "Novo" },
  { value: "visualizado", label: "Visualizado" },
  { value: "resolvido", label: "Resolvido" },
];

const PERIOD_OPTIONS = [
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
  { value: "all", label: "Todo período" },
] as const;

function Alertas() {
  const { data: alertas = [], isLoading } = useUnifiedAlerts();
  const { data: properties = [] } = useProperties();
  const updateStatus = useUpdateUnifiedAlertStatus();

  const [category, setCategory] = useState<"all" | UnifiedAlertCategory>("all");
  const [severity, setSeverity] = useState<"all" | "alta" | "media" | "baixa">("all");
  const [status, setStatus] = useState<"all" | UnifiedAlertStatus>("all");
  const [propertyId, setPropertyId] = useState<string>("all");
  const [period, setPeriod] = useState<(typeof PERIOD_OPTIONS)[number]["value"]>("30");

  const filtered = useMemo(() => {
    const cutoff = period === "all" ? null : Date.now() - Number(period) * 24 * 60 * 60 * 1000;
    return alertas.filter((a) => {
      if (category !== "all" && a.category !== category) return false;
      if (severity !== "all" && a.severidade !== severity) return false;
      if (status !== "all" && a.status !== status) return false;
      if (propertyId !== "all" && a.property_id !== propertyId) return false;
      if (cutoff !== null && new Date(a.date).getTime() < cutoff) return false;
      return true;
    });
  }, [alertas, category, severity, status, propertyId, period]);

  const hasFilter = category !== "all" || severity !== "all" || status !== "all" || propertyId !== "all" || period !== "30";
  const clearFilters = () => {
    setCategory("all");
    setSeverity("all");
    setStatus("all");
    setPropertyId("all");
    setPeriod("30");
  };
  const sevCounts = useMemo(() => {
    const acc = { alta: 0, media: 0, baixa: 0 };
    for (const a of filtered) if (a.status !== "resolvido") acc[a.severidade] += 1;
    return acc;
  }, [filtered]);

  const handleStatusChange = async (a: UnifiedAlert, newStatus: UnifiedAlertStatus) => {
    if (a.source_table === "property_diagnostics") {
      toast.info("Diagnósticos são gerados automaticamente pelas regras.");
      return;
    }
    try {
      await updateStatus.mutateAsync({ id: a.id, source_table: a.source_table, status: newStatus });
      toast.success("Status atualizado");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <AppLayout title="Alertas" subtitle="Monitoramento, licenças e diagnósticos críticos">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        {/* Resumo por gravidade (atalho de filtro) */}
        <div role="group" aria-label="Filtrar por gravidade" className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-border bg-border shadow-card">
          {SEV_META.map((s) => {
            const active = severity === s.value;
            return (
              <button
                key={s.value}
                type="button"
                aria-pressed={active}
                onClick={() => setSeverity(active ? "all" : s.value)}
                className={cn("flex items-center gap-3 bg-card px-4 py-3.5 text-left transition-colors sm:px-5", active ? "bg-accent" : "hover:bg-accent/50")}
              >
                <s.Icon className={cn("h-4 w-4 shrink-0", s.text)} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="font-display-wide num block text-[22px] font-semibold leading-none">{sevCounts[s.value]}</span>
                  <span className="mt-1 block truncate text-[12.5px] text-muted-foreground">Gravidade {s.label.toLowerCase()}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Filtros */}
        <section aria-label="Filtros" className="rounded-xl border border-border bg-card p-4 shadow-card">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <FilterField id="f-tipo" label="Tipo">
              <select id="f-tipo" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className={selectCls}>
                <option value="all">Todos os tipos</option>
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </FilterField>
            <FilterField id="f-sev" label="Gravidade">
              <select id="f-sev" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)} className={selectCls}>
                <option value="all">Todas</option>
                {SEV_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </FilterField>
            <FilterField id="f-status" label="Status">
              <select id="f-status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls}>
                <option value="all">Todos</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </FilterField>
            <FilterField id="f-imovel" label="Imóvel">
              <select id="f-imovel" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={selectCls}>
                <option value="all">Todos</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </FilterField>
            <FilterField id="f-periodo" label="Período">
              <select id="f-periodo" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className={selectCls}>
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </FilterField>
          </div>
          <div className="mt-3 flex items-center justify-between text-[12.5px] text-muted-foreground">
            <span aria-live="polite">
              <span className="num font-semibold text-foreground">{filtered.length}</span> de{" "}
              <span className="num">{alertas.length}</span> alerta{alertas.length !== 1 ? "s" : ""}
            </span>
            {hasFilter && (
              <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary hover:bg-accent">
                <X className="h-3.5 w-3.5" aria-hidden="true" /> Limpar filtros
              </button>
            )}
          </div>
        </section>

        {/* Lista */}
        <section aria-label="Alertas" className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {isLoading ? (
            <div className="px-6 py-14 text-center text-[13.5px] text-muted-foreground">Carregando alertas…</div>
          ) : alertas.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <Bell className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="text-[14.5px] font-medium">Nenhum alerta por enquanto</p>
                <p className="mx-auto mt-1 max-w-md text-[13.5px] text-muted-foreground">
                  Os alertas aparecem aqui quando o monitoramento detecta mudanças nos imóveis, quando uma licença entra na janela de
                  vencimento ou quando o diagnóstico encontra algo crítico.
                </p>
              </div>
              <Link to="/monitoramento" className="text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
                Ligar o monitoramento dos imóveis
              </Link>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <p className="text-[13.5px] text-muted-foreground">Nenhum alerta com esses filtros.</p>
              <button type="button" onClick={clearFilters} className="text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
                Limpar filtros
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((a) => {
                const cat = CATEGORY_OPTIONS.find((c) => c.value === a.category);
                const CatIcon = cat?.Icon ?? Bell;
                const sev = SEV_META.find((x) => x.value === a.severidade) ?? SEV_META[2];
                const resolved = a.status === "resolvido";
                return (
                  <li
                    key={`${a.source_table}-${a.id}`}
                    className={cn("flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start", resolved && "opacity-70")}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <sev.Icon className={cn("mt-0.5 h-4 w-4 shrink-0", sev.text)} aria-label={`Gravidade ${sev.label.toLowerCase()}`} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-semibold leading-snug">{a.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <CatIcon className="h-3.5 w-3.5" aria-hidden="true" />
                            {cat?.label ?? a.category}
                          </span>
                          {a.property_name && <span className="font-medium text-foreground/80">{a.property_name}</span>}
                          <time dateTime={a.date} className="num">{new Date(a.date).toLocaleDateString("pt-BR")}</time>
                          <StatusBadge status={a.status} />
                        </div>
                        {a.description && <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-foreground/80">{a.description}</p>}
                      </div>
                    </div>
                    {a.source_table !== "property_diagnostics" ? (
                      !resolved && (
                        <div className="flex shrink-0 items-center gap-1.5 pl-7 sm:pl-0">
                          {a.status !== "visualizado" && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(a, "visualizado")}
                              aria-label={`Marcar "${a.title}" como visto`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-medium hover:bg-accent"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Marcar visto
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleStatusChange(a, "resolvido")}
                            aria-label={`Marcar "${a.title}" como resolvido`}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[12.5px] font-semibold text-primary-foreground hover:brightness-110"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Resolver
                          </button>
                        </div>
                      )
                    ) : (
                      <span className="shrink-0 pl-7 text-[12px] text-muted-foreground sm:pl-0">Gerado pelo diagnóstico</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AppLayout>
  );
}

const SEV_META = [
  { value: "alta", label: "Alta", Icon: AlertOctagon, text: "text-destructive" },
  { value: "media", label: "Média", Icon: AlertTriangle, text: "text-warning" },
  { value: "baixa", label: "Baixa", Icon: Info, text: "text-info" },
] as const;

const selectCls =
  "h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20";

function FilterField({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-[12.5px] font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function StatusBadge({ status }: { status: UnifiedAlertStatus }) {
  const map: Record<UnifiedAlertStatus, { label: string; cls: string }> = {
    novo: { label: "Novo", cls: "border-info/30 bg-info/10 text-info" },
    visualizado: { label: "Visto", cls: "border-border bg-muted text-muted-foreground" },
    resolvido: { label: "Resolvido", cls: "border-success/30 bg-success/10 text-success" },
  };
  const s = map[status];
  return <span className={cn("rounded-full border px-2 py-px text-[11.5px] font-medium", s.cls)}>{s.label}</span>;
}
