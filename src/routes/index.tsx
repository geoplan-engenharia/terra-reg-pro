import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { useProperties, useUnifiedAlerts, useLicenses } from "@/lib/queries";
import { useConsultationHistory } from "@/lib/history";
import { useAuth } from "@/lib/auth";
import { seedDemoData } from "@/lib/seed-demo";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertOctagon,
  AlertTriangle,
  Info,
  Map as MapIcon,
  Sparkles,
  Loader2,
  FileSearch,
  FileCheck2,
  Bell,
  Users,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SubscriptionCard } from "@/components/SubscriptionCard";
import { OnboardingChecklist } from "@/components/OnboardingChecklist";
import { GeoTerraMark } from "@/components/AppSidebar";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Visão geral — GeoTerra" }] }),
  component: RootGate,
});

function RootGate() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Carregando" />
      </div>
    );
  }
  if (!user) return <Navigate to="/landing" />;
  return <Dashboard />;
}

/* ------------------------------------------------------------------ */

const fmtInt = (n: number) => n.toLocaleString("pt-BR");
const fmtHa = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const DAY = 86400000;

function diasAte(date: string | null) {
  if (!date) return null;
  return Math.ceil((new Date(date).getTime() - Date.now()) / DAY);
}

function relativo(date: string) {
  try {
    return formatDistanceToNow(new Date(date), { addSuffix: true, locale: ptBR });
  } catch {
    return new Date(date).toLocaleDateString("pt-BR");
  }
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: { to: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col rounded-xl border border-border bg-card shadow-card", className)}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold leading-snug">{title}</h2>
          {description && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{description}</p>}
        </div>
        {action && (
          <Link
            to={action.to as never}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[12.5px] font-medium text-primary hover:bg-accent"
          >
            {action.label}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function EmptyLine({ icon: Icon, children, cta }: { icon: React.ElementType; children: ReactNode; cta?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="max-w-xs text-[13px] text-muted-foreground">{children}</p>
      {cta}
    </div>
  );
}

const SEV = [
  { key: "alta", label: "Alta", Icon: AlertOctagon, bar: "bg-destructive", text: "text-destructive" },
  { key: "media", label: "Média", Icon: AlertTriangle, bar: "bg-warning", text: "text-warning" },
  { key: "baixa", label: "Baixa", Icon: Info, bar: "bg-info", text: "text-info" },
] as const;

const JANELAS = [
  { key: "vencidas", label: "Vencidas", sub: "já expiradas", rule: "bg-destructive", text: "text-destructive" },
  { key: "d30", label: "Até 30 dias", sub: "renovar agora", rule: "bg-destructive", text: "text-destructive" },
  { key: "d90", label: "31 a 90 dias", sub: "preparar renovação", rule: "bg-warning", text: "text-warning" },
  { key: "d180", label: "91 a 180 dias", sub: "no radar", rule: "bg-info", text: "text-info" },
] as const;

const FONTE: Record<string, string> = {
  relatorio: "Relatório",
  car: "CAR",
  sigef: "SIGEF",
  mapbiomas: "MapBiomas",
};

/* ------------------------------------------------------------------ */

function Dashboard() {
  const { profile, isAdmin } = useAuth();
  const props = useProperties();
  const unified = useUnifiedAlerts();
  const licenses = useLicenses();
  const history = useConsultationHistory();
  const qc = useQueryClient();
  const [seeding, setSeeding] = useState(false);

  const items = props.data ?? [];
  const totalArea = items.reduce((s, i) => s + (i.area_ha ?? 0), 0);
  const monitoradosList = items.filter((i) => i.monitorado);
  const monitorados = monitoradosList.length;
  const areaMonitorada = monitoradosList.reduce((s, i) => s + (i.area_ha ?? 0), 0);
  const comRisco = items.filter((i) => i.car_status === "pendente" || i.sigef_status === "nao_certificado").length;
  const sigefOk = items.filter((i) => i.sigef_status === "certificado").length;

  const unifiedList = unified.data ?? [];
  const novosPorSev = useMemo(() => {
    const acc = { alta: 0, media: 0, baixa: 0 };
    for (const a of unifiedList) if (a.status === "novo") acc[a.severidade] += 1;
    return acc;
  }, [unifiedList]);
  const novos = novosPorSev.alta + novosPorSev.media + novosPorSev.baixa;
  const emAberto = unifiedList.filter((a) => a.status !== "resolvido").length;
  const imoveisAltaSev = new Set(
    unifiedList
      .filter((a) => a.severidade === "alta" && a.source_table === "property_diagnostics" && a.property_id)
      .map((a) => a.property_id!),
  ).size;
  const alertasRecentes = useMemo(
    () =>
      [...unifiedList]
        .filter((a) => a.status !== "resolvido")
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 6),
    [unifiedList],
  );

  const licList = licenses.data ?? [];
  const janelas = useMemo(() => {
    const acc = { vencidas: 0, d30: 0, d90: 0, d180: 0 };
    for (const l of licList) {
      const d = diasAte(l.expiration_date);
      if (d === null) continue;
      if (d < 0) acc.vencidas += 1;
      else if (d <= 30) acc.d30 += 1;
      else if (d <= 90) acc.d90 += 1;
      else if (d <= 180) acc.d180 += 1;
    }
    return acc;
  }, [licList]);
  const proximas = useMemo(
    () =>
      licList
        .map((l) => ({ l, d: diasAte(l.expiration_date) }))
        .filter((x): x is { l: (typeof licList)[number]; d: number } => x.d !== null && x.d >= 0 && x.d <= 180)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4),
    [licList],
  );

  const consultas = (history.data ?? []).slice(0, 6);

  const loadDemo = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      const res = await seedDemoData(profile.organization_id);
      if (res.inserted) {
        toast.success("Dados de demonstração carregados!");
        qc.invalidateQueries();
      } else {
        toast.info(res.reason ?? "Nada a fazer.");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSeeding(false);
    }
  };

  const empty = !props.isLoading && items.length === 0;
  const loadingNum = (loading: boolean, v: string) => (loading ? "–" : v);

  return (
    <AppLayout title="Visão geral" subtitle="Situação da carteira de imóveis">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        {/* Cabeçalho da página */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="truncate text-[13px] text-muted-foreground">{profile?.organization_name}</p>
            <h2 className="font-display mt-0.5 text-[25px] font-semibold leading-tight sm:text-[28px]">
              Olá, {profile?.full_name?.split(" ")[0] ?? "boas-vindas"}
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {empty && isAdmin && (
              <button
                onClick={loadDemo}
                disabled={seeding}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-accent disabled:opacity-60"
              >
                {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-primary" />}
                Carregar dados de demonstração
              </button>
            )}
            <Link
              to="/mapa"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-glow transition hover:brightness-110"
            >
              <MapIcon className="h-4 w-4" /> Consultar imóvel no mapa
            </Link>
          </div>
        </div>

        {/* Faixa de indicadores */}
        <section
          aria-label="Indicadores da carteira"
          className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card shadow-card lg:grid-cols-4"
        >
          <Kpi
            label="Imóveis monitorados"
            value={loadingNum(props.isLoading, fmtInt(monitorados))}
            detail={`de ${fmtInt(items.length)} na carteira`}
            ratio={items.length ? monitorados / items.length : 0}
          />
          <Kpi
            label="Área monitorada"
            value={loadingNum(props.isLoading, fmtHa(areaMonitorada))}
            unit="ha"
            detail={`${fmtHa(totalArea)} ha cadastrados`}
          />
          <Kpi
            label="Alertas em aberto"
            value={loadingNum(unified.isLoading, fmtInt(emAberto))}
            detail={imoveisAltaSev > 0 ? `${imoveisAltaSev} imóve${imoveisAltaSev === 1 ? "l" : "is"} com diagnóstico crítico` : "Nenhum imóvel com diagnóstico crítico"}
            tone={imoveisAltaSev > 0 ? "danger" : undefined}
          />
          <Kpi
            label="Com pendência fundiária"
            value={loadingNum(props.isLoading, fmtInt(comRisco))}
            detail={comRisco > 0 ? "CAR pendente ou sem certificação SIGEF" : `${fmtInt(sigefOk)} certificados no SIGEF`}
            tone={comRisco > 0 ? "warn" : undefined}
          />
        </section>

        {/* Alertas e licenças */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <Panel
            className="lg:col-span-2"
            title="Alertas novos por gravidade"
            description="Ainda não vistos pela equipe"
            action={{ to: "/alertas", label: "Central de alertas" }}
          >
            <div className="flex flex-1 flex-col px-5 pb-5">
              <div className="flex items-baseline gap-2">
                <span className="font-display-wide num text-[39px] font-semibold leading-none">
                  {loadingNum(unified.isLoading, fmtInt(novos))}
                </span>
                <span className="text-[13px] text-muted-foreground">alerta{novos === 1 ? "" : "s"} novo{novos === 1 ? "" : "s"}</span>
              </div>
              {/* barra segmentada: proporção por gravidade */}
              <div
                className="mt-4 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={`Alta ${novosPorSev.alta}, média ${novosPorSev.media}, baixa ${novosPorSev.baixa}`}
              >
                {novos > 0 &&
                  SEV.map((s) =>
                    novosPorSev[s.key] > 0 ? (
                      <div key={s.key} className={cn("h-full first:rounded-l-full last:rounded-r-full", s.bar)} style={{ flexGrow: novosPorSev[s.key] }} />
                    ) : null,
                  )}
              </div>
              <ul className="mt-4 divide-y divide-border">
                {SEV.map((s) => (
                  <li key={s.key} className="flex items-center gap-3 py-2.5">
                    <s.Icon className={cn("h-4 w-4 shrink-0", s.text)} aria-hidden="true" />
                    <span className="text-[13.5px]">{s.label}</span>
                    <span className="num ml-auto text-[15px] font-semibold">{fmtInt(novosPorSev[s.key])}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>

          <Panel
            className="lg:col-span-3"
            title="Licenças a vencer"
            description="Janelas de 30, 90 e 180 dias até o vencimento"
            action={{ to: "/licencas", label: "Todas as licenças" }}
          >
            <div className="grid grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-4">
              {JANELAS.map((j) => (
                <div key={j.key} className="relative bg-card px-5 py-4">
                  <span aria-hidden="true" className={cn("absolute inset-x-5 top-0 h-[3px] rounded-b", j.rule, janelas[j.key] === 0 && "opacity-25")} />
                  <div className="font-display-wide num text-[28px] font-semibold leading-none">
                    {loadingNum(licenses.isLoading, fmtInt(janelas[j.key]))}
                  </div>
                  <div className="mt-1.5 text-[13px] font-medium">{j.label}</div>
                  <div className="text-[12px] text-muted-foreground">{j.sub}</div>
                </div>
              ))}
            </div>
            {proximas.length === 0 ? (
              <EmptyLine icon={FileCheck2}>
                {licList.length === 0
                  ? "Cadastre as licenças dos clientes para receber avisos a 180, 90 e 30 dias do vencimento."
                  : "Nenhuma licença vence nos próximos 180 dias."}
              </EmptyLine>
            ) : (
              <ul className="divide-y divide-border">
                {proximas.map(({ l, d }) => (
                  <li key={l.id}>
                    <Link to="/licencas" className="flex items-center gap-3 px-5 py-2.5 hover:bg-accent/50">
                      <span className="inline-flex h-6 min-w-10 items-center justify-center rounded border border-primary/25 bg-primary/8 px-1.5 font-mono text-[11.5px] font-medium text-primary">
                        {l.license_type}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{l.property_name ?? l.license_number ?? "Licença"}</span>
                        <span className="block truncate text-[12px] text-muted-foreground">{l.client_name ?? l.issuing_body ?? "—"}</span>
                      </span>
                      <span className="text-right">
                        <span className={cn("num block text-[13px] font-semibold", d <= 30 ? "text-destructive" : d <= 90 ? "text-warning" : "text-foreground")}>
                          {d === 0 ? "hoje" : `${d} dia${d === 1 ? "" : "s"}`}
                        </span>
                        <span className="num block text-[12px] text-muted-foreground">
                          {new Date(l.expiration_date!).toLocaleDateString("pt-BR")}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        {/* Consultas e alertas recentes */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Panel title="Últimas consultas" description="Consultas e relatórios da equipe" action={{ to: "/historico", label: "Histórico" }}>
            {history.isLoading ? (
              <ListSkeleton />
            ) : consultas.length === 0 ? (
              <EmptyLine
                icon={FileSearch}
                cta={
                  <Link to="/mapa" className="mt-1 text-[13px] font-medium text-primary hover:underline">
                    Fazer a primeira consulta
                  </Link>
                }
              >
                Nenhuma consulta registrada. Busque um imóvel por matrícula, CAR, CCIR ou coordenada.
              </EmptyLine>
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {consultas.map((c) => (
                  <li key={c.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-0.5 inline-flex h-6 min-w-[68px] items-center justify-center rounded bg-secondary px-1.5 text-[11.5px] font-medium text-secondary-foreground">
                      {c.data_source_key ? FONTE[c.data_source_key] ?? c.data_source_key : "Consulta"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium">{c.property_name ?? "Imóvel removido"}</div>
                      <div className="truncate text-[12px] text-muted-foreground">
                        {c.user_name ?? c.user_email ?? "—"}
                        {c.result_summary ? ` — ${c.result_summary}` : ""}
                      </div>
                    </div>
                    <time dateTime={c.created_at} className="shrink-0 text-[12px] text-muted-foreground">
                      {relativo(c.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Alertas recentes" description="Em aberto, do mais novo ao mais antigo" action={{ to: "/alertas", label: "Ver todos" }}>
            {unified.isLoading ? (
              <ListSkeleton />
            ) : alertasRecentes.length === 0 ? (
              <EmptyLine icon={Bell}>
                Nenhum alerta em aberto. Ative o monitoramento dos imóveis para ser avisado de embargos, desmatamento e vencimentos.
              </EmptyLine>
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {alertasRecentes.map((a) => {
                  const s = SEV.find((x) => x.key === a.severidade) ?? SEV[2];
                  return (
                    <li key={`${a.source_table}-${a.id}`} className="flex items-start gap-3 px-5 py-3">
                      <s.Icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.text)} aria-label={`Gravidade ${s.label.toLowerCase()}`} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium">{a.title}</div>
                        <div className="truncate text-[12px] text-muted-foreground">
                          {a.property_name ?? a.license_label ?? a.description ?? ""}
                        </div>
                      </div>
                      <time dateTime={a.date} className="shrink-0 text-[12px] text-muted-foreground">
                        {relativo(a.date)}
                      </time>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        {/* Imóveis + plano */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Panel className="xl:col-span-2" title="Imóveis da carteira" description="Cadastrados mais recentemente" action={{ to: "/monitoramento", label: "Monitoramento" }}>
            {empty ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 border-t border-border px-6 py-12 text-center">
                <GeoTerraMark className="h-10 w-10 text-primary" />
                <div>
                  <p className="text-[14px] font-medium">Sua carteira ainda está vazia</p>
                  <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted-foreground">
                    Localize um imóvel no mapa e salve na carteira para acompanhar CAR, SIGEF, embargos e licenças.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/mapa" className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground">
                    <MapIcon className="h-4 w-4" /> Abrir o mapa
                  </Link>
                  <Link to="/clientes" className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3.5 text-[13px] font-medium hover:bg-accent">
                    <Users className="h-4 w-4" /> Cadastrar cliente
                  </Link>
                </div>
              </div>
            ) : props.isLoading ? (
              <ListSkeleton />
            ) : (
              <div className="overflow-x-auto border-t border-border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[12px] text-muted-foreground">
                      <th scope="col" className="px-5 py-2.5 font-medium">Imóvel</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Município</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Área</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">CAR</th>
                      <th scope="col" className="px-5 py-2.5 font-medium">Monitorado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.slice(0, 8).map((i) => (
                      <tr key={i.id} className="border-t border-border transition-colors hover:bg-accent/40">
                        <td className="px-5 py-2.5">
                          <div className="font-medium">{i.name}</div>
                          <div className="text-[12px] text-muted-foreground">{i.owner_name ?? "—"}</div>
                        </td>
                        <td className="px-3 py-2.5 text-[13px]">
                          {i.municipio ?? "—"}
                          {i.uf ? `/${i.uf}` : ""}
                        </td>
                        <td className="num px-3 py-2.5 text-right text-[13px]">{fmtHa(i.area_ha ?? 0)} ha</td>
                        <td className="px-3 py-2.5">
                          <CarBadge status={i.car_status} />
                        </td>
                        <td className="px-5 py-2.5 text-[13px]">
                          {i.monitorado ? (
                            <span className="inline-flex items-center gap-1.5 text-success">
                              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" /> Sim
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Não</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="space-y-5">
            <SubscriptionCard />
            <OnboardingChecklist />
          </div>
        </div>
      </div>
    </AppLayout>
  );
}

function Kpi({
  label,
  value,
  unit,
  detail,
  ratio,
  tone,
}: {
  label: string;
  value: string;
  unit?: string;
  detail: string;
  ratio?: number;
  tone?: "warn" | "danger";
}) {
  return (
    <div className="border-border px-5 py-4 [&:not(:last-child)]:border-r max-lg:[&:nth-child(2)]:border-r-0 max-lg:[&:nth-child(-n+2)]:border-b">
      <div className="text-[12.5px] text-muted-foreground">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="font-display-wide num text-[28px] font-semibold leading-none sm:text-[31px]">{value}</span>
        {unit && <span className="text-[13px] text-muted-foreground">{unit}</span>}
      </div>
      {typeof ratio === "number" && (
        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
      )}
      <div
        className={cn(
          "mt-2 text-[12px]",
          tone === "danger" ? "text-destructive" : tone === "warn" ? "text-warning" : "text-muted-foreground",
        )}
      >
        {detail}
      </div>
    </div>
  );
}

function CarBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    ativo: { label: "Ativo", cls: "border-success/30 bg-success/10 text-success" },
    pendente: { label: "Pendente", cls: "border-warning/30 bg-warning/10 text-warning" },
    cancelado: { label: "Cancelado", cls: "border-destructive/30 bg-destructive/10 text-destructive" },
    suspenso: { label: "Suspenso", cls: "border-destructive/30 bg-destructive/10 text-destructive" },
    nao_cadastrado: { label: "Sem CAR", cls: "border-border bg-muted text-muted-foreground" },
  };
  const s = map[status] ?? { label: status, cls: "border-border bg-muted text-muted-foreground" };
  return <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[12px] font-medium", s.cls)}>{s.label}</span>;
}

function ListSkeleton() {
  return (
    <div className="space-y-3 border-t border-border px-5 py-4" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-6 w-16 animate-pulse rounded bg-muted" />
          <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
          <div className="h-3 w-14 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
