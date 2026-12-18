import { createFileRoute } from "@tanstack/react-router";
import { AdminLayout } from "@/components/AdminLayout";
import { useState, useRef, useMemo } from "react";
import {
  Plug, Plus, Upload, Loader2, CheckCircle2, XCircle, Clock,
  FileArchive, MapPin, Layers, AlertCircle, X, Trash2, Sparkles, Ban, RotateCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  useIntegrationProviders, useIntegrationJobs, useUpsertProvider,
  useUploadAndIngestSicar, useDeleteIntegrationJob, useCleanupOrphanFiles,
  useCancelIntegrationJob, usePregenerateTiles, useRemoteIngest,
  type IntegrationProvider, type IntegrationJobStatus, type IntegrationJob,
  type ImportProgress,
} from "@/lib/integration-queries";
import { RemoteIngestSection } from "@/components/RemoteIngestSection";
import { isRemoteProvider, KIND_LABELS } from "@/lib/remote-ingest-core";

export const Route = createFileRoute("/admin/integracoes")({
  head: () => ({
    meta: [
      { title: "Integrações — Admin GeoTerra" },
      { name: "description", content: "Gestão de integrações com fontes oficiais (SIGEF, CAR, IBAMA, INPE, FUNAI, ANA) e upload de shapefiles." },
    ],
  }),
  component: IntegracoesPage,
});

const UFS = ["AC","AL","AM","AP","BA","CE","DF","ES","GO","MA","MG","MS","MT","PA","PB","PE","PI","PR","RJ","RN","RO","RR","RS","SC","SE","SP","TO"];

const statusBadge: Record<IntegrationJobStatus, { label: string; cls: string; Icon: typeof Clock }> = {
  pendente: { label: "Pendente", cls: "border-muted-foreground/40 bg-muted/30 text-muted-foreground", Icon: Clock },
  processando: { label: "Processando", cls: "border-info/40 bg-info/10 text-info", Icon: Loader2 },
  sucesso: { label: "Sucesso", cls: "border-success/40 bg-success/10 text-success", Icon: CheckCircle2 },
  erro: { label: "Erro", cls: "border-destructive/40 bg-destructive/10 text-destructive", Icon: XCircle },
  cancelado: { label: "Cancelado", cls: "border-muted-foreground/40 bg-muted/30 text-muted-foreground", Icon: X },
};

function IntegracoesPage() {
  const { data: providers = [], isLoading } = useIntegrationProviders();
  const { data: jobs = [] } = useIntegrationJobs();
  // execuções que já foram substituídas por uma mais nova do mesmo provedor e UF:
  // não oferecem "Retomar" (retomar a antiga só refaria trabalho)
  const supersededJobs = useMemo(() => {
    const newest = new Map<string, number>();
    for (const j of jobs) {
      const k = `${j.provider_id}|${j.uf ?? ""}`;
      const t = Date.parse(j.created_at);
      if (!newest.has(k) || t > newest.get(k)!) newest.set(k, t);
    }
    return new Set(jobs.filter((j) => Date.parse(j.created_at) < (newest.get(`${j.provider_id}|${j.uf ?? ""}`) ?? 0)).map((j) => j.id));
  }, [jobs]);
  const upsert = useUpsertProvider();
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const ingest = useUploadAndIngestSicar(setProgress);
  const deleteJob = useDeleteIntegrationJob();
  const cleanupOrphans = useCleanupOrphanFiles();
  const cancelJob = useCancelIntegrationJob();
  const pregen = usePregenerateTiles();
  const [tilesJobId, setTilesJobId] = useState<string | null>(null);
  const [resumeInfo, setResumeInfo] = useState<{ jobId: string; text: string } | null>(null);
  const resumeIngest = useRemoteIngest((p) => {
    if (!p.jobId) return;
    const label =
      p.phase === "downloading"
        ? `Baixando ${p.processed.toLocaleString("pt-BR")}${p.total ? ` de ${p.total.toLocaleString("pt-BR")}` : ""}${p.retry ? ` (nova tentativa ${p.retry})` : ""}`
        : p.phase === "finalizing" ? "Finalizando no banco..."
        : p.phase === "tiles" ? `Gerando tiles ${p.processed.toLocaleString("pt-BR")}${p.total ? `/${p.total.toLocaleString("pt-BR")}` : ""}`
        : p.phase === "done" ? "Concluído" : "Retomando...";
    setResumeInfo({ jobId: p.jobId, text: label });
  });
  const [newOpen, setNewOpen] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<IntegrationProvider | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<IntegrationJob | null>(null);

  const sicarProviders = useMemo(
    () => providers.filter((p) => p.kind === "shapefile_upload"),
    [providers]
  );
  const uploadProviders = useMemo(
    () => sicarProviders.filter((p) => p.status === "ativo"),
    [sicarProviders]
  );
  const otherProviders = useMemo(() => providers.filter((p) => !isRemoteProvider(p)), [providers]);
  const providerById = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers]);

  const handleSeed = async () => {
    try {
      await upsert.mutateAsync({
        key: "sicar-shapefile",
        name: "SICAR — Shapefile Estadual",
        description: "Importação de shapefiles oficiais do SICAR (download manual em car.gov.br/publico/imoveis/index).",
        kind: "shapefile_upload",
        data_source_key: "sicar-shapefile",
        layer_type: "car",
        default_color: "#5fbb6f",
        status: "ativo",
      });
      toast.success("Provedor SICAR criado");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <AdminLayout title="Integrações" subtitle="Gerencie provedores reais de dados e execute ingestões">
      <div className="p-6 space-y-6 max-w-7xl">
        {/* Fontes oficiais com importação automática (WFS / ArcGIS) */}
        <RemoteIngestSection providers={providers} jobs={jobs} />

        {/* Header actions */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-md bg-primary/10 border border-primary/30 flex items-center justify-center">
              <Plug className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="text-sm font-semibold">Upload de shapefile e outros provedores</div>
              <div className="text-xs text-muted-foreground">
                {providers.length} provedor(es) · {jobs.length} execução(ões) recente(s)
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {sicarProviders.length === 0 && (
              <button
                onClick={handleSeed}
                disabled={upsert.isPending}
                className="inline-flex items-center gap-2 h-9 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition disabled:opacity-50"
              >
                {upsert.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Criar provedor SICAR
              </button>
            )}
            <button
              onClick={async () => {
                if (!confirm("Remover todos os arquivos órfãos do storage (que não estão associados a nenhuma execução)?")) return;
                try {
                  const r = await cleanupOrphans.mutateAsync();
                  toast.success(`Limpeza concluída: ${r.removed} arquivo(s) removido(s), ${r.kept} mantido(s).`);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
              disabled={cleanupOrphans.isPending}
              title="Remove arquivos do bucket que não estão referenciados em nenhuma execução"
              className="inline-flex items-center gap-2 h-9 px-3 rounded-md border border-warning/40 bg-warning/5 text-warning text-xs font-medium hover:bg-warning/10 transition disabled:opacity-50"
            >
              {cleanupOrphans.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Limpar órfãos
            </button>
            <button
              onClick={() => setNewOpen(true)}
              className="inline-flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-card text-xs font-medium hover:bg-accent/10 transition"
            >
              <Plus className="h-3.5 w-3.5" /> Novo provedor
            </button>
          </div>
        </div>

        {/* About SICAR */}
        <div className="rounded-lg border border-info/30 bg-info/5 p-4 flex gap-3">
          <AlertCircle className="h-5 w-5 text-info shrink-0 mt-0.5" />
          <div className="text-xs text-foreground/90 space-y-1.5">
            <div className="font-semibold text-sm text-info">Sobre o upload de shapefile</div>
            <p>
              Use o upload quando a fonte oficial não estiver disponível na importação automática acima
              (ex.: <strong>shapefiles estaduais do SICAR</strong>, baixados em car.gov.br → "Base de downloads",
              ou bases recebidas de órgãos estaduais). Escolha o provedor de destino e a UF; o sistema irá:
            </p>
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>Ler o shapefile no navegador e extrair os polígonos;</li>
              <li>Criar/atualizar a camada do provedor nesta UF, visível no mapa;</li>
              <li>Cruzar automaticamente com imóveis cadastrados (via código CAR) e atualizar status, área e localização.</li>
            </ol>
          </div>
        </div>

        {/* Providers grid */}
        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Provedores por upload</div>
          {isLoading ? (
            <div className="text-xs text-muted-foreground flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
            </div>
          ) : otherProviders.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              Nenhum provedor configurado. Clique em "Criar provedor SICAR" para começar.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {otherProviders.map((p) => (
                <ProviderCard
                  key={p.id}
                  provider={p}
                  onUpload={() => setSelectedProvider(p)}
                  jobsCount={jobs.filter((j) => j.provider_id === p.id).length}
                />
              ))}
            </div>
          )}
        </div>

        {/* Recent jobs */}
        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Execuções recentes</div>
          {jobs.length === 0 ? (
            <div className="text-xs text-muted-foreground">Nenhuma execução ainda.</div>
          ) : (
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/30 text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Status</th>
                    <th className="text-left px-3 py-2 font-medium">Fonte</th>
                    <th className="text-left px-3 py-2 font-medium">UF</th>
                    <th className="text-left px-3 py-2 font-medium">Origem</th>
                    <th className="text-right px-3 py-2 font-medium">Feições</th>
                    <th className="text-right px-3 py-2 font-medium">Imóveis vinculados</th>
                    <th className="text-left px-3 py-2 font-medium">Quando</th>
                    <th className="text-right px-3 py-2 font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((j) => {
                    const s = statusBadge[j.status];
                    const prov = providerById.get(j.provider_id);
                    const remoteJob = prov ? isRemoteProvider(prov) : false;
                    return (
                      <tr key={j.id} className="border-t border-border">
                        <td className="px-3 py-2">
                          <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium", s.cls)}>
                            <s.Icon className={cn("h-3 w-3", j.status === "processando" && "animate-spin")} />
                            {s.label}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5 max-w-[14rem]">
                            {prov && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: prov.default_color }} aria-hidden="true" />}
                            <span className="truncate" title={prov?.name ?? ""}>{prov?.name ?? "—"}</span>
                          </div>
                          <div className="text-[10px] text-muted-foreground">{remoteJob ? "Automática" : "Upload"}</div>
                        </td>
                        <td className="px-3 py-2">{j.uf ?? (remoteJob ? "BR" : "—")}</td>
                        <td className="px-3 py-2 max-w-xs truncate" title={j.source_label ?? ""}>
                          {j.source_label ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{j.features_imported.toLocaleString("pt-BR")}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{j.properties_linked}</td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {new Date(j.created_at).toLocaleString("pt-BR")}
                          {j.error_message && (
                            <div className="text-destructive text-[10px] mt-0.5">{j.error_message}</div>
                          )}
                          {j.log && j.status === "processando" && (
                            <div className="text-info text-[10px] mt-0.5">{j.log}</div>
                          )}
                          {j.status === "processando" && !j.total_features && j.processed_features > 0 && (
                            <div className="text-[10px] text-muted-foreground mt-0.5">{j.processed_features.toLocaleString("pt-BR")} feições baixadas</div>
                          )}
                          {j.status === "processando" && j.total_features && j.total_features > 0 && (
                            <div className="mt-1 h-1 w-32 rounded-full bg-muted overflow-hidden">
                              <div
                                className="h-full bg-info transition-all"
                                style={{ width: `${Math.min(100, Math.round((j.processed_features / j.total_features) * 100))}%` }}
                              />
                            </div>
                          )}
                          {j.status === "sucesso" && j.tiles_status === "sob_demanda" && (
                            <div className="mt-1 text-[10px] text-muted-foreground">Tiles gerados sob demanda (camada nacional)</div>
                          )}
                          {j.status === "sucesso" && j.tiles_total != null && j.tiles_total > 0 && (
                            <div className="mt-1">
                              <div className="text-[10px] text-muted-foreground">
                                Tiles: {(j.tiles_done ?? 0).toLocaleString("pt-BR")}/{j.tiles_total.toLocaleString("pt-BR")}
                                {j.tiles_status === "concluido" ? ` · ${(j.tiles_saved ?? 0).toLocaleString("pt-BR")} salvos` : ""}
                              </div>
                              <div className="h-1 w-32 rounded-full bg-muted overflow-hidden">
                                <div className="h-full bg-primary transition-all"
                                  style={{ width: `${Math.min(100, Math.round(((j.tiles_done ?? 0) / j.tiles_total) * 100))}%` }} />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            {j.status === "sucesso" && j.layer_id && (
                              <button
                                onClick={async () => {
                                  const resume = j.tiles_status === "parcial" || j.tiles_status === "gerando";
                                  setTilesJobId(j.id);
                                  try {
                                    const r = await pregen.mutateAsync({ jobId: j.id, restart: !resume });
                                    toast.success(`Tiles gerados: ${r.saved.toLocaleString("pt-BR")} recortes salvos`);
                                  } catch (e) {
                                    toast.error(`Geração interrompida: ${(e as Error).message}. Clique de novo para continuar.`);
                                  } finally {
                                    setTilesJobId(null);
                                  }
                                }}
                                disabled={pregen.isPending}
                                title={j.tiles_status === "parcial" || j.tiles_status === "gerando" ? "Continuar geração de tiles" : "Gerar tiles"}
                                className="inline-flex items-center gap-1 h-7 px-2 rounded border border-border text-[11px] hover:bg-primary/10 hover:text-primary hover:border-primary/40 transition disabled:opacity-30"
                              >
                                {tilesJobId === j.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
                                {j.tiles_status === "parcial" || j.tiles_status === "gerando" ? "Continuar tiles" : "Gerar tiles"}
                              </button>
                            )}
                            {(j.status === "erro" || j.status === "cancelado") && remoteJob && j.layer_id && (j.remote_offset ?? 0) > 0 && !supersededJobs.has(j.id) && (
                              <button
                                onClick={async () => {
                                  setResumeInfo({ jobId: j.id, text: "Retomando..." });
                                  try {
                                    const r = await resumeIngest.mutateAsync({ resumeJobId: j.id });
                                    toast.success(`Importação concluída: ${(r.features ?? 0).toLocaleString("pt-BR")} feições`);
                                  } catch (e) {
                                    toast.error(`Importação parou de novo: ${(e as Error).message}. Clique em Retomar para continuar.`);
                                  } finally {
                                    setResumeInfo(null);
                                  }
                                }}
                                disabled={resumeIngest.isPending}
                                title={`Continuar a partir da feição ${(j.remote_offset ?? 0).toLocaleString("pt-BR")}, sem baixar de novo o que já entrou`}
                                className="inline-flex items-center gap-1 h-7 px-2 rounded border border-border text-[11px] hover:bg-primary/10 hover:text-primary hover:border-primary/40 transition disabled:opacity-30"
                              >
                                {resumeInfo?.jobId === j.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCw className="h-3.5 w-3.5" />}
                                {resumeInfo?.jobId === j.id ? resumeInfo.text : "Retomar"}
                              </button>
                            )}
                            {(j.status === "pendente" || j.status === "processando") && (
                              <button
                                onClick={async () => {
                                  if (!confirm("Cancelar esta execução? O processo em andamento será marcado como cancelado.")) return;
                                  try {
                                    await cancelJob.mutateAsync(j);
                                    toast.success("Execução cancelada");
                                  } catch (e) {
                                    toast.error((e as Error).message);
                                  }
                                }}
                                disabled={cancelJob.isPending}
                                title="Cancelar execução em andamento"
                                className="inline-flex items-center justify-center h-7 w-7 rounded border border-border hover:bg-warning/10 hover:text-warning hover:border-warning/40 transition disabled:opacity-30"
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => setConfirmDelete(j)}
                              disabled={j.status === "processando"}
                              title="Excluir execução, arquivo e camada associada"
                              className="inline-flex items-center justify-center h-7 w-7 rounded border border-border hover:bg-destructive/10 hover:text-destructive hover:border-destructive/40 transition disabled:opacity-30 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {selectedProvider && (
        <UploadModal
          provider={selectedProvider}
          providers={uploadProviders}
          onClose={() => { if (!ingest.isPending) { setSelectedProvider(null); setProgress(null); } }}
          progress={progress}
          onSubmit={async (provider, file, uf, label) => {
            try {
              setProgress({ phase: "parsing", processed: 0, total: 0, failed: 0 });
              const result = await ingest.mutateAsync({ provider, file, uf, label });
              const failed = result?.failed ?? 0;
              if (failed > 0) {
                toast.warning(`${result?.features ?? 0} importadas, ${failed} com erro.`);
              } else {
                toast.success(`${result?.features ?? 0} feições importadas, ${result?.linked ?? 0} imóveis vinculados.`);
              }
              setSelectedProvider(null);
              setProgress(null);
            } catch (e) {
              toast.error((e as Error).message);
              setProgress(null);
            }
          }}
          isSubmitting={ingest.isPending}
        />
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirmDelete(null)}>
          <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-border">
              <div className="text-sm font-semibold text-destructive flex items-center gap-2">
                <Trash2 className="h-4 w-4" /> Excluir execução?
              </div>
            </div>
            <div className="p-4 space-y-2 text-xs">
              <p>Esta ação irá remover permanentemente:</p>
              <ul className="list-disc pl-5 space-y-0.5 text-muted-foreground">
                <li>A camada e todas as feições importadas (se houver)</li>
                <li>O registro desta execução</li>
              </ul>
              <p className="pt-2 text-warning">Imóveis cadastrados vinculados não são afetados — apenas a camada visual no mapa.</p>
            </div>
            <div className="p-4 border-t border-border flex items-center justify-end gap-2">
              <button onClick={() => setConfirmDelete(null)} className="h-9 px-3 rounded-md border border-border text-xs hover:bg-accent/10">Cancelar</button>
              <button
                disabled={deleteJob.isPending}
                onClick={async () => {
                  try {
                    await deleteJob.mutateAsync({ job: confirmDelete });
                    toast.success("Execução excluída");
                    setConfirmDelete(null);
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
                className="h-9 px-4 rounded-md bg-destructive text-destructive-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
              >
                {deleteJob.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {newOpen && (
        <NewProviderModal
          onClose={() => setNewOpen(false)}
          onCreate={async (input) => {
            try {
              await upsert.mutateAsync(input);
              toast.success("Provedor criado");
              setNewOpen(false);
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
          isPending={upsert.isPending}
        />
      )}
    </AdminLayout>
  );
}

function ProviderCard({ provider, onUpload, jobsCount }: { provider: IntegrationProvider; onUpload: () => void; jobsCount: number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-md flex items-center justify-center" style={{ background: provider.default_color + "22", border: `1px solid ${provider.default_color}66` }}>
            <Layers className="h-4 w-4" style={{ color: provider.default_color }} />
          </div>
          <div>
            <div className="text-sm font-semibold">{provider.name}</div>
            <div className="text-[10px] text-muted-foreground uppercase tracking-wide">
              {provider.kind === "shapefile_upload" ? "Upload de shapefile" : provider.kind} · {KIND_LABELS[provider.layer_kind ?? ""] ?? provider.layer_type}
            </div>
          </div>
        </div>
        <span className={cn(
          "px-2 py-0.5 rounded text-[10px] font-medium border",
          provider.status === "ativo" ? "border-success/40 bg-success/10 text-success" :
          provider.status === "planejado" ? "border-info/40 bg-info/10 text-info" :
          "border-muted-foreground/40 bg-muted/30 text-muted-foreground"
        )}>{provider.status}</span>
      </div>
      {provider.description && (
        <p className="text-xs text-muted-foreground line-clamp-2">{provider.description}</p>
      )}
      <div className="flex items-center justify-between pt-2 border-t border-border">
        <span className="text-[11px] text-muted-foreground">{jobsCount} execução(ões)</span>
        {provider.kind === "shapefile_upload" && provider.status === "ativo" && (
          <button
            onClick={onUpload}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90"
          >
            <Upload className="h-3.5 w-3.5" /> Enviar shapefile
          </button>
        )}
      </div>
    </div>
  );
}

function UploadModal({
  provider: initialProvider, providers, onClose, onSubmit, isSubmitting, progress,
}: {
  provider: IntegrationProvider;
  providers: IntegrationProvider[];
  onClose: () => void;
  onSubmit: (provider: IntegrationProvider, file: File, uf: string, label?: string) => void;
  isSubmitting: boolean;
  progress: ImportProgress | null;
}) {
  const options = providers.some((p) => p.id === initialProvider.id) ? providers : [initialProvider, ...providers];
  const [providerId, setProviderId] = useState(initialProvider.id);
  const provider = options.find((p) => p.id === providerId) ?? initialProvider;
  const [uf, setUf] = useState("");
  const [label, setLabel] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  const pct = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
    : 0;
  const phaseLabel: Record<ImportProgress["phase"], string> = {
    parsing: progress && progress.total > 0
      ? `Lendo shapefile localmente... ${progress.total.toLocaleString("pt-BR")} feições encontradas`
      : "Lendo shapefile localmente no navegador...",
    starting: "Preparando camada...",
    clearing: `Limpando feições antigas da camada... ${progress?.processed.toLocaleString("pt-BR") ?? 0} removidas`,
    processing: `Processando feições... ${progress?.processed.toLocaleString("pt-BR") ?? 0} / ${progress?.total.toLocaleString("pt-BR") ?? 0}`,
    finalizing: "Cruzando com imóveis cadastrados...",
    tiles: "Pré-gerando recortes do mapa...",
    done: "Concluído!",
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={isSubmitting ? undefined : onClose}>
      <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div>
            <div className="text-sm font-semibold">Enviar shapefile</div>
            <div className="text-[11px] text-muted-foreground">{provider.name}</div>
          </div>
          <button disabled={isSubmitting} onClick={onClose} aria-label="Fechar" className="text-muted-foreground hover:text-foreground disabled:opacity-30"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label htmlFor="upload-provider" className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium flex items-center gap-1">
              <Layers className="h-3 w-3" /> Destino (provedor e tipo de camada)
            </label>
            <select
              id="upload-provider"
              value={providerId}
              disabled={isSubmitting}
              onChange={(e) => setProviderId(e.target.value)}
              className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
            >
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {KIND_LABELS[p.layer_kind ?? ""] ?? p.layer_type}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-muted-foreground mt-1">
              Cada provedor e UF tem a sua própria camada; reenviar substitui só a camada desta UF.
            </p>
          </div>
          <div>
            <label htmlFor="upload-uf" className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium flex items-center gap-1">
              <MapPin className="h-3 w-3" /> Estado (UF)
            </label>
            <select
              id="upload-uf"
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Selecione...</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
              Rótulo (opcional)
            </label>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex: Atualização Out/2025"
              className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium flex items-center gap-1">
              <FileArchive className="h-3 w-3" /> Arquivo (.zip contendo .shp/.dbf/.prj)
            </label>
            <input
              ref={fileRef}
              type="file"
              accept=".zip"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:opacity-90"
            />
            {file && (
              <div className="text-[11px] text-muted-foreground mt-1">
                {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
              </div>
            )}
          </div>
          <div className="rounded-md border border-warning/30 bg-warning/5 p-2.5 text-[11px] text-foreground/90">
            Arquivos podem ter centenas de MB. O processamento é feito em lotes de 500 feições — você verá o progresso em tempo real.
          </div>

          {progress && (
            <div className="rounded-md border border-info/30 bg-info/5 p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-foreground font-medium">{phaseLabel[progress.phase]}</span>
                {progress.total > 0 && <span className="tabular-nums text-info font-semibold">{pct}%</span>}
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-info transition-all duration-300"
                  style={{ width: progress.total > 0 ? `${pct}%` : "30%" }}
                />
              </div>
              {progress.failed > 0 && (
                <div className="text-[10px] text-warning">{progress.failed.toLocaleString("pt-BR")} feição(ões) com erro</div>
              )}
            </div>
          )}
        </div>
        <div className="p-4 border-t border-border flex items-center justify-end gap-2">
          <button disabled={isSubmitting} onClick={onClose} className="h-9 px-3 rounded-md border border-border text-xs hover:bg-accent/10 disabled:opacity-50">
            {isSubmitting ? "Aguarde..." : "Cancelar"}
          </button>
          <button
            disabled={!uf || !file || isSubmitting}
            onClick={() => file && onSubmit(provider, file, uf, label || undefined)}
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {isSubmitting ? "Processando..." : "Enviar e processar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function NewProviderModal({
  onClose, onCreate, isPending,
}: {
  onClose: () => void;
  onCreate: (input: { key: string; name: string; description?: string; kind: "shapefile_upload"; layer_type: string; layer_kind: string; default_color: string; status: "ativo"; data_source_key: string }) => void;
  isPending: boolean;
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [layerKind, setLayerKind] = useState("car");
  const [color, setColor] = useState("#5fbb6f");

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="text-sm font-semibold">Novo provedor de integração</div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Nome</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm" />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Chave (única, sem espaços)</label>
            <input value={key} onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-"))} className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm font-mono" />
          </div>
          <div>
            <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Descrição</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-input bg-input/40 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-provider-kind" className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Tipo de camada</label>
              <select id="new-provider-kind" value={layerKind} onChange={(e) => setLayerKind(e.target.value)} className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-3 text-sm">
                {Object.entries(KIND_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Cor</label>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="mt-1 w-full h-9 rounded-md border border-input bg-input/40 px-1" />
            </div>
          </div>
        </div>
        <div className="p-4 border-t border-border flex items-center justify-end gap-2">
          <button onClick={onClose} className="h-9 px-3 rounded-md border border-border text-xs hover:bg-accent/10">Cancelar</button>
          <button
            disabled={!name || !key || isPending}
            onClick={() => onCreate({
              key, name, description, kind: "shapefile_upload",
              layer_type: layerTypeForKind(layerKind), layer_kind: layerKind, default_color: color, status: "ativo",
              data_source_key: key,
            })}
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Criar
          </button>
        </div>
      </div>
    </div>
  );
}

// layer_type (enum antigo) correspondente ao kind escolhido
function layerTypeForKind(kind: string): string {
  switch (kind) {
    case "car": return "car";
    case "sigef": case "snci": return "sigef";
    case "embargo": case "auto_infracao": return "embargo";
    case "desmatamento": case "alerta_desmatamento": case "supressao": return "desmatamento";
    case "uso_solo": return "uso_solo";
    default: return "outros";
  }
}
