import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { useProperties, useToggleMonitor } from "@/lib/queries";
import { useAuth } from "@/lib/auth";
import { MapPin, Loader2, Map as MapIcon, Satellite, ShieldAlert, FileCheck2, RefreshCw } from "lucide-react";
import { useMonitorStates, useRunOrgMonitoring, useRunPropertyMonitoring } from "@/lib/intel";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/monitoramento")({
  head: () => ({ meta: [{ title: "Monitoramento — GeoTerra" }] }),
  component: Monitoramento,
});

type Filtro = "todos" | "ativos" | "pausados";

const CAR_LABEL: Record<string, string> = {
  ativo: "Ativo",
  pendente: "Pendente",
  cancelado: "Cancelado",
  suspenso: "Suspenso",
  nao_cadastrado: "Sem CAR",
};

function Monitoramento() {
  const { data: items = [], isLoading } = useProperties();
  const toggle = useToggleMonitor();
  const { canEditProperties } = useAuth();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const { data: states = [] } = useMonitorStates();
  const stateById = useMemo(() => new Map(states.map((st) => [st.property_id, st])), [states]);
  const runAll = useRunOrgMonitoring();
  const runOne = useRunPropertyMonitoring();
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const verificarTodos = async () => {
    try {
      const r = await runAll.mutateAsync();
      toast.success(r.novos_alertas ? `${r.novos_alertas} alerta(s) novo(s) em ${r.imoveis} imóvel(is).` : `${r.imoveis} imóvel(is) verificados. Nada novo.`);
    } catch (e) { toast.error((e as Error).message); }
  };
  const verificar = async (id: string) => {
    setCheckingId(id);
    try {
      const n = await runOne.mutateAsync(id);
      toast.success(n ? `${n} alerta(s) novo(s).` : "Verificado. Nada novo.");
    } catch (e) { toast.error((e as Error).message); } finally { setCheckingId(null); }
  };

  const handle = async (id: string, monitorado: boolean) => {
    setPendingId(id);
    try {
      await toggle.mutateAsync({ id, monitorado });
      toast.success(monitorado ? "Monitoramento ativo" : "Monitoramento pausado");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPendingId(null);
    }
  };

  const ativos = items.filter((i) => i.monitorado).length;
  const visiveis = items.filter((i) => (filtro === "ativos" ? i.monitorado : filtro === "pausados" ? !i.monitorado : true));

  return (
    <AppLayout title="Monitoramento" subtitle="Imóveis verificados continuamente">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        {/* O que é verificado */}
        <section aria-label="O que o monitoramento verifica" className="grid gap-px overflow-hidden rounded-xl border border-border bg-border shadow-card sm:grid-cols-3">
          {[
            { Icon: Satellite, t: "Desmatamento", d: "Novos alertas PRODES e DETER dentro do perímetro." },
            { Icon: ShieldAlert, t: "Embargos e cadastro", d: "Novas áreas embargadas e mudanças na situação do CAR." },
            { Icon: FileCheck2, t: "Crédito, TI, UC e licenças", d: "Glebas de crédito rural, áreas protegidas e licenças a 180, 90 e 30 dias." },
          ].map(({ Icon, t, d }) => (
            <div key={t} className="flex items-start gap-3 bg-card px-5 py-4">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <div className="text-[13.5px] font-semibold">{t}</div>
                <div className="text-[12.5px] text-muted-foreground">{d}</div>
              </div>
            </div>
          ))}
        </section>

        {/* Barra de controle */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13.5px] text-muted-foreground">
              <span className="num font-semibold text-foreground">{ativos}</span> de{" "}
              <span className="num font-semibold text-foreground">{items.length}</span> imóveis com monitoramento ativo
            </p>
            <button type="button" onClick={verificarTodos} disabled={runAll.isPending || ativos === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[12.5px] font-semibold hover:bg-accent disabled:opacity-50">
              {runAll.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verificar todos agora
            </button>
          </div>
          <div role="group" aria-label="Filtrar imóveis" className="inline-flex rounded-lg border border-border bg-card p-0.5">
            {(
              [
                ["todos", "Todos", items.length],
                ["ativos", "Ativos", ativos],
                ["pausados", "Pausados", items.length - ativos],
              ] as const
            ).map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={filtro === k}
                onClick={() => setFiltro(k)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors",
                  filtro === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                <span className="num text-[12px] text-muted-foreground">{n}</span>
              </button>
            ))}
          </div>
        </div>

        <section aria-label="Imóveis" className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[13.5px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando imóveis…
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <MapIcon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="text-[14.5px] font-medium">Nenhum imóvel na carteira</p>
                <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-muted-foreground">
                  Localize um imóvel no mapa e salve na carteira. Depois é só ligar o monitoramento aqui.
                </p>
              </div>
              <Link to="/mapa" className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground">
                <MapIcon className="h-4 w-4" /> Abrir o mapa
              </Link>
            </div>
          ) : visiveis.length === 0 ? (
            <p className="px-6 py-14 text-center text-[13.5px] text-muted-foreground">
              {filtro === "ativos" ? "Nenhum imóvel com monitoramento ativo." : "Todos os imóveis estão com monitoramento ativo."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {visiveis.map((im) => {
                const busy = pendingId === im.id;
                return (
                  <li key={im.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5">
                    <div className="min-w-[200px] flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn("h-2 w-2 shrink-0 rotate-45", im.monitorado ? "bg-success" : "bg-muted-foreground/40")}
                        />
                        <span className="truncate text-[14px] font-semibold">{im.name}</span>
                      </div>
                      <div className="mt-0.5 inline-flex items-center gap-1 pl-4 text-[12.5px] text-muted-foreground">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {im.municipio ?? "—"}
                        {im.uf ? `/${im.uf}` : ""}
                      </div>
                    </div>
                    <dl className="grid grid-cols-[5.5rem_5.5rem_5.5rem] gap-x-6 text-[12.5px] md:grid-cols-[6rem_6rem_6rem_7rem_6rem]">
                      <div>
                        <dt className="text-muted-foreground">Área</dt>
                        <dd className="num font-medium">{(im.area_ha ?? 0).toLocaleString("pt-BR")} ha</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">CAR</dt>
                        <dd className="font-medium">{CAR_LABEL[im.car_status] ?? im.car_status}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Matrícula</dt>
                        <dd className="num font-medium truncate" title={im.matricula_number ?? ""}>{im.matricula_number ?? "—"}</dd>
                      </div>
                      <div className="hidden md:block">
                        <dt className="text-muted-foreground">Verificado em</dt>
                        <dd className="num font-medium">
                          {stateById.get(im.id)?.last_run_at
                            ? new Date(stateById.get(im.id)!.last_run_at).toLocaleDateString("pt-BR")
                            : "—"}
                        </dd>
                      </div>
                      <div className="hidden md:block">
                        <dt className="text-muted-foreground">Restrições</dt>
                        <dd className={cn("num font-medium", (stateById.get(im.id)?.summary?.restricoes ?? 0) > 0 && "text-destructive")}>
                          {stateById.get(im.id)?.summary?.restricoes ?? "—"}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex w-full items-center justify-between gap-3 sm:w-[13rem] sm:justify-end">
                      <button type="button" onClick={() => verificar(im.id)} disabled={checkingId === im.id}
                        aria-label={`Verificar ${im.name} agora`} title="Verificar agora"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-accent disabled:opacity-50">
                        {checkingId === im.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      </button>
                      <span className={cn("text-[12.5px] font-medium", im.monitorado ? "text-success" : "text-muted-foreground")}>
                        {im.monitorado ? "Ativo" : "Pausado"}
                      </span>
                      <button
                        type="button"
                        disabled={!canEditProperties || toggle.isPending}
                        onClick={() => handle(im.id, !im.monitorado)}
                        className={cn(
                          "inline-flex h-8 min-w-[92px] items-center justify-center gap-1.5 rounded-md px-3 text-[12.5px] font-semibold transition disabled:opacity-60",
                          im.monitorado
                            ? "border border-border bg-card hover:bg-accent"
                            : "bg-primary text-primary-foreground hover:brightness-110",
                        )}
                        aria-label={`${im.monitorado ? "Pausar" : "Ativar"} monitoramento de ${im.name}`}
                      >
                        {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                        {im.monitorado ? "Pausar" : "Ativar"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        {!canEditProperties && items.length > 0 && (
          <p className="text-[12.5px] text-muted-foreground">Seu perfil pode ver o monitoramento, mas só administradores e técnicos podem ativar ou pausar.</p>
        )}
      </div>
    </AppLayout>
  );
}
