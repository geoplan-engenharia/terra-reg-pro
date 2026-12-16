import { useEffect, useMemo, useState } from "react";
import {
  CloudDownload, Loader2, Ban, AlertTriangle, CheckCircle2, MapPin, Globe2, Layers, X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  useRemoteIngest, cancelIntegrationJobById,
  type IntegrationProvider, type IntegrationJob, type RemoteIngestProgress,
} from "@/lib/integration-queries";
import { UF_SIGLAS, isRemoteProvider, KIND_LABELS } from "@/lib/remote-ingest-core";

const fmt = (n: number) => n.toLocaleString("pt-BR");

function phaseText(p: RemoteIngestProgress): string {
  switch (p.phase) {
    case "starting": return "Preparando camada...";
    case "clearing": return p.processed > 0
      ? `Limpando feições antigas... ${fmt(p.processed)} removidas`
      : "Limpando feições antigas...";
    case "downloading": return p.total != null
      ? `Baixando ${fmt(p.processed)} de ${fmt(p.total)} feições`
      : `Baixando feições... ${fmt(p.processed)} até agora`;
    case "finalizing": return "Finalizando: vinculando imóveis e rodando o monitoramento...";
    case "tiles": return p.total ? `Gerando tiles ${fmt(p.processed)} de ${fmt(p.total)}` : "Gerando tiles do mapa...";
    case "done": return "Concluído";
  }
}

function phasePct(p: RemoteIngestProgress): number | null {
  if ((p.phase === "downloading" || p.phase === "tiles") && p.total && p.total > 0) {
    return Math.min(100, Math.round((p.processed / p.total) * 100));
  }
  if (p.phase === "done") return 100;
  return null;
}

const PHASES: { key: RemoteIngestProgress["phase"]; label: string }[] = [
  { key: "starting", label: "Preparando" },
  { key: "clearing", label: "Limpando" },
  { key: "downloading", label: "Baixando" },
  { key: "finalizing", label: "Finalizando" },
  { key: "tiles", label: "Tiles" },
];

export function RemoteIngestSection({ providers, jobs }: { providers: IntegrationProvider[]; jobs: IntegrationJob[] }) {
  const remote = useMemo(() => providers.filter(isRemoteProvider), [providers]);
  const [progress, setProgress] = useState<RemoteIngestProgress | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ufs, setUfs] = useState<Record<string, string>>({});
  const [cancelling, setCancelling] = useState(false);
  const ingest = useRemoteIngest(setProgress);
  const running = ingest.isPending;

  // A importação é orquestrada pelo navegador: avisa antes de fechar a aba.
  useEffect(() => {
    if (!running) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [running]);

  const lastJob = (providerId: string) => jobs.find((j) => j.provider_id === providerId);

  const start = async (p: IntegrationProvider) => {
    const national = p.config?.national === true;
    const uf = national ? null : ufs[p.id];
    if (!national && !uf) {
      setErrors((e) => ({ ...e, [p.id]: "Selecione a UF antes de importar." }));
      return;
    }
    setErrors((e) => { const n = { ...e }; delete n[p.id]; return n; });
    setActiveId(p.id);
    setProgress(null);
    try {
      const r = await ingest.mutateAsync({ provider: p, uf });
      const feats = r.features ?? 0;
      if (feats === 0) {
        setErrors((e) => ({ ...e, [p.id]: "A fonte não retornou nenhuma feição válida para este filtro." }));
        toast.warning(`${p.name}: nenhuma feição importada.`);
      } else {
        const extra = (r.failed ?? 0) > 0 ? `, ${fmt(r.failed ?? 0)} com erro` : "";
        toast.success(`${p.name}${uf ? ` (${uf})` : ""}: ${fmt(feats)} feições importadas${extra}.`);
        if (!r.tilesOk) toast.message("Os tiles não foram gerados por completo. Use “Continuar tiles” na tabela de execuções.");
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (/cancelada/i.test(msg)) toast.message("Importação cancelada.");
      else {
        setErrors((er) => ({ ...er, [p.id]: msg }));
        toast.error(`Falha na importação: ${msg}`);
      }
    } finally {
      setActiveId(null);
      setProgress(null);
      setCancelling(false);
    }
  };

  const cancel = async () => {
    if (!progress?.jobId) return;
    if (!confirm("Cancelar a importação em andamento? As feições já gravadas permanecem até a próxima importação.")) return;
    setCancelling(true);
    try { await cancelIntegrationJobById(progress.jobId); }
    catch (e) { toast.error((e as Error).message); setCancelling(false); }
  };

  if (remote.length === 0) return null;

  return (
    <section aria-labelledby="fontes-oficiais-titulo" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="fontes-oficiais-titulo" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" /> Fontes oficiais — importação automática
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Baixa os dados direto dos serviços públicos (WFS / ArcGIS), em páginas, substituindo a camada da UF escolhida.
            Mantenha esta aba aberta até o fim.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {remote.map((p) => {
          const national = p.config?.national === true;
          const attribution = typeof p.config?.attribution === "string" ? p.config.attribution : null;
          const protocol = String(p.config?.protocol ?? "").toUpperCase();
          const kind = p.layer_kind ?? "outros";
          const isActive = activeId === p.id;
          const err = errors[p.id];
          const job = lastJob(p.id);
          const pct = isActive && progress ? phasePct(progress) : null;
          const phaseIdx = isActive && progress ? PHASES.findIndex((x) => x.key === progress.phase) : -1;
          const selectId = `uf-${p.id}`;
          return (
            <article
              key={p.id}
              aria-busy={isActive}
              className={cn(
                "rounded-lg border bg-card p-4 flex flex-col gap-3 transition",
                isActive ? "border-info/50 ring-1 ring-info/30" : "border-border",
                p.status !== "ativo" && "opacity-60",
              )}
            >
              <div className="flex items-start gap-3">
                <div
                  className="h-9 w-9 shrink-0 rounded-md flex items-center justify-center"
                  style={{ background: p.default_color + "22", border: `1px solid ${p.default_color}66` }}
                  aria-hidden="true"
                >
                  <Layers className="h-4 w-4" style={{ color: p.default_color }} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold leading-tight">{p.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium">
                      <span className="h-2 w-2 rounded-full" style={{ background: p.default_color }} aria-hidden="true" />
                      {KIND_LABELS[kind] ?? kind}
                    </span>
                    <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{protocol}</span>
                  </div>
                </div>
              </div>

              {p.description && <p className="text-xs text-muted-foreground line-clamp-3">{p.description}</p>}
              {attribution && <p className="text-[10px] text-muted-foreground">Fonte: {attribution}</p>}

              {job && !isActive && (
                <p className="text-[10px] text-muted-foreground">
                  Última execução{job.uf ? ` (${job.uf})` : ""}: {new Date(job.created_at).toLocaleString("pt-BR")} ·{" "}
                  <span className={cn(
                    job.status === "sucesso" && "text-success",
                    job.status === "erro" && "text-destructive",
                    job.status === "processando" && "text-info",
                  )}>{job.status}</span>
                  {job.status === "sucesso" && ` · ${fmt(job.features_imported)} feições`}
                </p>
              )}

              <div className="mt-auto flex items-end gap-2 pt-2 border-t border-border">
                {national ? (
                  <div className="flex-1 text-[11px] text-muted-foreground flex items-center gap-1 h-9">
                    <Globe2 className="h-3.5 w-3.5" aria-hidden="true" /> Abrangência nacional
                  </div>
                ) : (
                  <div className="flex-1">
                    <label htmlFor={selectId} className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium flex items-center gap-1">
                      <MapPin className="h-3 w-3" aria-hidden="true" /> UF
                    </label>
                    <select
                      id={selectId}
                      value={ufs[p.id] ?? ""}
                      disabled={running}
                      onChange={(e) => {
                        const v = e.target.value;
                        setUfs((u) => ({ ...u, [p.id]: v }));
                        setErrors((er) => { const n = { ...er }; delete n[p.id]; return n; });
                      }}
                      className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                    >
                      <option value="">Selecione...</option>
                      {UF_SIGLAS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                )}
                {isActive ? (
                  <button
                    type="button"
                    onClick={cancel}
                    disabled={cancelling || !progress?.jobId || progress.phase === "tiles"}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-warning/40 bg-warning/5 text-warning text-xs font-medium hover:bg-warning/10 transition disabled:opacity-50"
                  >
                    {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Ban className="h-3.5 w-3.5" aria-hidden="true" />}
                    Cancelar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => start(p)}
                    disabled={running || p.status !== "ativo"}
                    aria-label={`Importar ${p.name}${!national && ufs[p.id] ? ` — ${ufs[p.id]}` : ""}`}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition disabled:opacity-50"
                  >
                    <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" /> Importar
                  </button>
                )}
              </div>

              {isActive && (
                <div className="rounded-md border border-info/30 bg-info/5 p-3 space-y-2">
                  <ol className="flex flex-wrap gap-x-2 gap-y-1 text-[10px]" aria-label="Fases da importação">
                    {PHASES.map((ph, i) => (
                      <li
                        key={ph.key}
                        aria-current={i === phaseIdx ? "step" : undefined}
                        className={cn(
                          "inline-flex items-center gap-1",
                          i < phaseIdx ? "text-success" : i === phaseIdx ? "text-info font-semibold" : "text-muted-foreground",
                        )}
                      >
                        {i < phaseIdx ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          : i === phaseIdx ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          : <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />}
                        {ph.label}
                      </li>
                    ))}
                  </ol>
                  <div className="flex items-center justify-between gap-2 text-[11px]" aria-live="polite">
                    <span className="font-medium">{progress ? phaseText(progress) : "Iniciando..."}</span>
                    {pct != null && <span className="tabular-nums text-info font-semibold">{pct}%</span>}
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`Progresso da importação de ${p.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct ?? undefined}
                    aria-valuetext={progress ? phaseText(progress) : "Iniciando"}
                    className="h-2 rounded-full bg-muted overflow-hidden"
                  >
                    <div
                      className={cn("h-full bg-info transition-all duration-300", pct == null && "animate-pulse")}
                      style={{ width: pct != null ? `${pct}%` : "35%" }}
                    />
                  </div>
                  {progress?.retry && (
                    <p className="text-[10px] text-warning">
                      A fonte demorou ou falhou — nova tentativa {progress.retry} de 3 com página menor...
                    </p>
                  )}
                  {progress && progress.failed > 0 && (
                    <p className="text-[10px] text-warning">{fmt(progress.failed)} feição(ões) com geometria inválida ou erro ao gravar</p>
                  )}
                  {cancelling && <p className="text-[10px] text-muted-foreground">Cancelando após a página atual...</p>}
                </div>
              )}

              {err && !isActive && (
                <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2.5 text-[11px] text-destructive flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="flex-1">{err}</span>
                  <button
                    type="button"
                    onClick={() => setErrors((er) => { const n = { ...er }; delete n[p.id]; return n; })}
                    aria-label="Fechar aviso de erro"
                    className="text-destructive/70 hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
