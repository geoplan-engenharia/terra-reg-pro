import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { useConsultationHistory, type ConsultationHistoryRow } from "@/lib/history";
import { useProperties } from "@/lib/queries";
import { useMemo, useState } from "react";
import { History as HistoryIcon, X, User as UserIcon, Calendar, Eye, FileDown, Loader2 } from "lucide-react";
import { ReportModal } from "@/components/ReportModal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/historico")({
  head: () => ({ meta: [{ title: "Histórico — GeoTerra" }] }),
  component: HistoricoPage,
});

const sourceLabel: Record<string, { label: string; cls: string }> = {
  relatorio: { label: "Relatório", cls: "border-primary/30 bg-primary/10 text-primary" },
  car: { label: "Consulta CAR", cls: "border-border bg-secondary text-secondary-foreground" },
  sigef: { label: "Consulta SIGEF", cls: "border-border bg-secondary text-secondary-foreground" },
  mapbiomas: { label: "MapBiomas", cls: "border-border bg-secondary text-secondary-foreground" },
};

const fieldCls =
  "mt-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20";

function HistoricoPage() {
  const [propertyId, setPropertyId] = useState<string>("");
  const [userFilter, setUserFilter] = useState<string>("");
  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("");
  const [detail, setDetail] = useState<ConsultationHistoryRow | null>(null);
  const [reopenPropertyId, setReopenPropertyId] = useState<string | null>(null);

  const filter = useMemo(
    () => ({
      propertyId: propertyId || undefined,
      from: from ? new Date(from + "T00:00:00").toISOString() : undefined,
      to: to ? new Date(to + "T23:59:59").toISOString() : undefined,
    }),
    [propertyId, from, to]
  );

  const { data: rows = [], isLoading } = useConsultationHistory(filter);
  const { data: properties = [] } = useProperties();

  const filteredByUser = useMemo(() => {
    if (!userFilter) return rows;
    const q = userFilter.toLowerCase();
    return rows.filter(
      (r) =>
        (r.user_name ?? "").toLowerCase().includes(q) ||
        (r.user_email ?? "").toLowerCase().includes(q)
    );
  }, [rows, userFilter]);

  const clearFilters = () => {
    setPropertyId("");
    setUserFilter("");
    setFrom("");
    setTo("");
  };

  const hasFilter = propertyId || userFilter || from || to;

  return (
    <AppLayout title="Histórico" subtitle="Consultas e relatórios emitidos pela equipe">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        {/* Filtros */}
        <section aria-label="Filtros" className="rounded-xl border border-border bg-card p-4 shadow-card">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
            <div>
              <label htmlFor="h-imovel" className="text-[12.5px] font-medium text-muted-foreground">Imóvel</label>
              <select id="h-imovel" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={fieldCls}>
                <option value="">Todos</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="h-usuario" className="text-[12.5px] font-medium text-muted-foreground">Usuário</label>
              <input id="h-usuario" value={userFilter} onChange={(e) => setUserFilter(e.target.value)} placeholder="Nome ou e-mail" className={fieldCls} />
            </div>
            <div>
              <label htmlFor="h-de" className="text-[12.5px] font-medium text-muted-foreground">De</label>
              <input id="h-de" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={fieldCls} />
            </div>
            <div>
              <label htmlFor="h-ate" className="text-[12.5px] font-medium text-muted-foreground">Até</label>
              <input id="h-ate" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={fieldCls} />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between text-[12.5px] text-muted-foreground">
            <span aria-live="polite">
              <span className="num font-semibold text-foreground">{filteredByUser.length}</span> registro{filteredByUser.length !== 1 ? "s" : ""}
            </span>
            {hasFilter && (
              <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary hover:bg-accent">
                <X className="h-3.5 w-3.5" aria-hidden="true" /> Limpar filtros
              </button>
            )}
          </div>
        </section>

        {/* Resultados */}
        <section aria-label="Registros" className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-[13.5px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico…
            </div>
          ) : filteredByUser.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <HistoryIcon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              {hasFilter ? (
                <>
                  <p className="text-[13.5px] text-muted-foreground">Nenhuma consulta com esses filtros.</p>
                  <button type="button" onClick={clearFilters} className="text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
                    Limpar filtros
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-[14.5px] font-medium">Nenhuma consulta registrada ainda</p>
                    <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-muted-foreground">
                      Cada consulta e cada ficha emitida pela equipe fica registrada aqui, com usuário, data e resumo.
                    </p>
                  </div>
                  <Link to="/mapa" className="text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
                    Consultar um imóvel
                  </Link>
                </>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {filteredByUser.map((row) => {
                const src = row.data_source_key
                  ? sourceLabel[row.data_source_key] ?? { label: row.data_source_key, cls: "border-border bg-secondary text-secondary-foreground" }
                  : { label: "Consulta", cls: "border-border bg-secondary text-secondary-foreground" };
                return (
                  <li key={row.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
                    <span className={cn("inline-flex h-6 w-fit shrink-0 items-center rounded border px-2 text-[12px] font-medium sm:w-[112px] sm:justify-center", src.cls)}>
                      {src.label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold">{row.property_name ?? "Imóvel removido"}</div>
                      {row.result_summary && <p className="mt-0.5 line-clamp-1 text-[13px] text-muted-foreground">{row.result_summary}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <UserIcon className="h-3 w-3" aria-hidden="true" /> {row.user_name ?? row.user_email ?? "—"}
                        </span>
                        <span className="num inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" aria-hidden="true" />
                          <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("pt-BR")}</time>
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetail(row)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12.5px] font-medium hover:bg-accent"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Ver resumo
                      </button>
                      {row.property_id && row.data_source_key === "relatorio" && (
                        <button
                          type="button"
                          onClick={() => setReopenPropertyId(row.property_id)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[12.5px] font-semibold text-primary-foreground hover:brightness-110"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" /> Reemitir
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Detail modal */}
      {detail && (
        <div
          className="fixed inset-0 z-[2000] grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resumo-titulo"
          onKeyDown={(e) => e.key === "Escape" && setDetail(null)}
        >
          <div className="w-full max-w-lg space-y-3 rounded-xl border border-border bg-card p-5 shadow-panel">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[12.5px] text-muted-foreground">Resumo da consulta</div>
                <h3 id="resumo-titulo" className="font-display mt-0.5 text-[17px] font-semibold">{detail.property_name ?? "—"}</h3>
              </div>
              <button type="button" autoFocus onClick={() => setDetail(null)} aria-label="Fechar" className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-2 text-sm">
              <div className="flex justify-between border-b border-border/50 py-1.5">
                <span className="text-muted-foreground text-[12.5px]">Tipo</span>
                <span className="font-medium">{detail.data_source_key ? sourceLabel[detail.data_source_key]?.label ?? detail.data_source_key : "—"}</span>
              </div>
              <div className="flex justify-between border-b border-border/50 py-1.5">
                <span className="text-muted-foreground text-[12.5px]">Usuário</span>
                <span className="font-medium">{detail.user_name ?? detail.user_email ?? "—"}</span>
              </div>
              <div className="flex justify-between border-b border-border/50 py-1.5">
                <span className="text-muted-foreground text-[12.5px]">Data</span>
                <span className="font-medium">{new Date(detail.created_at).toLocaleString("pt-BR")}</span>
              </div>
              <div className="border-b border-border/50 py-1.5">
                <div className="text-muted-foreground text-[12.5px] mb-1">Resumo</div>
                <div className="text-sm whitespace-pre-wrap">{detail.result_summary ?? "—"}</div>
              </div>
              {detail.query_params && Object.keys(detail.query_params).length > 0 && (
                <div className="py-1.5">
                  <div className="text-muted-foreground text-[12.5px] mb-1">Parâmetros</div>
                  <pre className="text-[11px] font-mono bg-background/40 border border-border rounded p-2 overflow-auto">
                    {JSON.stringify(detail.query_params, null, 2)}
                  </pre>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setDetail(null)} className="h-9 rounded-md border border-border px-3 text-sm font-medium hover:bg-accent">Fechar</button>
              {detail.property_id && (
                <button
                  onClick={() => { setReopenPropertyId(detail.property_id); setDetail(null); }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:brightness-110"
                >
                  <FileDown className="h-4 w-4" /> Reemitir relatório
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {reopenPropertyId && <ReportModal propertyId={reopenPropertyId} onClose={() => setReopenPropertyId(null)} />}
    </AppLayout>
  );
}
