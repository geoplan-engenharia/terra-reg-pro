import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import shp from "shpjs";
import { kindCategory } from "@/lib/remote-ingest-core";

export type IntegrationProviderKind = "shapefile_upload" | "rest_api" | "wms_wfs" | "scraping" | "manual";
export type IntegrationProviderStatus = "ativo" | "planejado" | "desativado";
export type IntegrationJobStatus = "pendente" | "processando" | "sucesso" | "erro" | "cancelado";

export interface IntegrationProvider {
  id: string;
  key: string;
  name: string;
  description: string | null;
  kind: IntegrationProviderKind;
  data_source_key: string | null;
  layer_type: string;
  layer_kind?: string | null;
  default_color: string;
  config: Record<string, unknown>;
  status: IntegrationProviderStatus;
  created_at: string;
  updated_at: string;
}

export interface IntegrationJob {
  id: string;
  provider_id: string;
  organization_id: string | null;
  triggered_by: string | null;
  status: IntegrationJobStatus;
  storage_path: string | null;
  geojson_path: string | null;
  uf: string | null;
  source_label: string | null;
  features_imported: number;
  properties_linked: number;
  total_features: number | null;
  processed_features: number;
  failed_features: number;
  layer_id: string | null;
  log: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
  tiles_status?: string | null;
  tiles_done?: number;
  tiles_total?: number | null;
  tiles_saved?: number;
  remote_offset?: number;
}

export interface ImportProgress {
  phase: "parsing" | "starting" | "clearing" | "processing" | "finalizing" | "tiles" | "done";
  processed: number;
  total: number;
  failed: number;
}

const sb = supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any

export function useIntegrationProviders() {
  return useQuery({
    queryKey: ["integration_providers"],
    queryFn: async (): Promise<IntegrationProvider[]> => {
      const { data, error } = await sb.from("integration_providers").select("*").order("name");
      if (error) throw error;
      return (data ?? []) as IntegrationProvider[];
    },
  });
}

export function useIntegrationJobs(providerId?: string | null) {
  return useQuery({
    queryKey: ["integration_jobs", providerId ?? "all"],
    queryFn: async (): Promise<IntegrationJob[]> => {
      let q = sb.from("integration_jobs").select("*").order("created_at", { ascending: false }).limit(50);
      if (providerId) q = q.eq("provider_id", providerId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as IntegrationJob[];
    },
    refetchInterval: 4000,
  });
}

export function useUpsertProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: Partial<IntegrationProvider> & { name: string; key: string }) => {
      const { data, error } = await sb.from("integration_providers").upsert(p, { onConflict: "key" }).select().single();
      if (error) throw error;
      return data as IntegrationProvider;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integration_providers"] }),
  });
}

const CHUNK_SIZE = 500;
const CHUNK_DELAY_MS = 300;
const CLEAR_BATCH = 5000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chave da fonte/camada por provedor + UF (cada estado tem a sua camada). */
export function layerKeyFor(provider: Pick<IntegrationProvider, "key">, uf: string | null): string {
  return `${provider.key}-${uf ? uf.toLowerCase() : "br"}`;
}

/** Nome da camada pelo name_template do provedor (ou "<provedor> — UF"). */
export function layerNameFor(provider: Pick<IntegrationProvider, "name" | "config">, uf: string | null): string {
  const tpl = typeof provider.config?.name_template === "string" && provider.config.name_template.trim()
    ? (provider.config.name_template as string)
    : "{NOME} — {UF}";
  return tpl.replace(/\{UF\}/g, uf ? uf.toUpperCase() : "Brasil").replace(/\{NOME\}/g, provider.name);
}

/**
 * Apaga as feições de uma camada em lotes pela RPC clear_layer_features_batch
 * (o DELETE direto estoura o tempo limite em camadas grandes). Só super admin.
 */
export async function clearLayerFeatures(
  layerId: string,
  onProgress?: (removed: number) => void,
  shouldStop?: () => Promise<boolean>,
): Promise<number> {
  let removed = 0;
  for (;;) {
    const { data, error } = await sb.rpc("clear_layer_features_batch", { _layer_id: layerId, _limit: CLEAR_BATCH });
    if (error) throw new Error(`Falha ao limpar feições antigas: ${error.message}`);
    const n = Number(data ?? 0);
    removed += n;
    onProgress?.(removed);
    if (n < CLEAR_BATCH) return removed;
    if (shouldStop && (await shouldStop())) return removed;
  }
}

async function jobIsCancelled(jobId: string): Promise<boolean> {
  const { data } = await sb.from("integration_jobs").select("status").eq("id", jobId).maybeSingle();
  return data?.status === "cancelado";
}

async function markJobError(jobId: string, message: string) {
  await sb.from("integration_jobs").update({
    status: "erro",
    error_message: message.slice(0, 500),
    finished_at: new Date().toISOString(),
  }).eq("id", jobId).eq("status", "processando");
}

export interface FinalizeResult {
  features?: number;
  linked?: number;
  failed?: number;
  monitoramento?: Record<string, unknown>;
}

export function useUploadAndIngestSicar(
  onProgress?: (p: ImportProgress) => void
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      provider: IntegrationProvider; file: File; uf: string; label?: string;
    }): Promise<FinalizeResult> => {
      const { provider, file, label } = input;
      const uf = input.uf.toUpperCase();

      // 1) Parse local do shapefile no browser
      onProgress?.({ phase: "parsing", processed: 0, total: 0, failed: 0 });
      const arrayBuf = await file.arrayBuffer();
      const parsed = await shp(arrayBuf);
      const features: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      const collect = (fc: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        if (!fc) return;
        if (Array.isArray(fc)) { fc.forEach(collect); return; }
        if (fc.type === "FeatureCollection" && Array.isArray(fc.features)) {
          features.push(...fc.features);
        } else if (fc.type === "Feature") {
          features.push(fc);
        }
      };
      collect(parsed);
      const total = features.length;
      if (total === 0) throw new Error("Shapefile sem feições");
      onProgress?.({ phase: "parsing", processed: total, total, failed: 0 });

      // 2) Cria job e prepara camada; as feições seguem em chunks pelo frontend
      const { data: { user } } = await sb.auth.getUser();
      onProgress?.({ phase: "starting", processed: 0, total, failed: 0 });
      const { data: job, error: jobErr } = await sb.from("integration_jobs").insert({
        provider_id: provider.id,
        triggered_by: user?.id ?? null,
        status: "pendente",
        uf,
        source_label: label ?? file.name,
      }).select().single();
      if (jobErr) throw new Error(`Falha ao criar job: ${jobErr.message}`);

      try {
        // 3) Cria/atualiza a camada do provedor nesta UF (cada UF tem a sua: importar
        // um segundo estado não apaga o primeiro)
        const kind = provider.layer_kind ?? (provider.layer_type === "car" ? "car" : "outros");
        const layerKey = layerKeyFor(provider, uf);
        const baseName = layerNameFor(provider, uf);
        const layerName = `${baseName}${label ? ` (${label})` : ""}`;
        const attribution = typeof provider.config?.attribution === "string" ? provider.config.attribution : null;
        const { error: dsErr } = await sb.from("data_sources").upsert({
          key: layerKey,
          name: baseName,
          description: provider.description,
          source_kind: "geoespacial",
          source_type: "arquivo",
          category: kindCategory(kind),
          status: "ativa",
          enabled: true,
          last_sync_at: new Date().toISOString(),
        }, { onConflict: "key" });
        if (dsErr) throw new Error(`Erro ao registrar a fonte: ${dsErr.message}`);
        const { data: layer, error: layerErr } = await sb.from("data_layers").upsert({
          data_source_key: layerKey,
          name: layerName,
          layer_type: provider.layer_type ?? "car",
          kind,
          uf,
          attribution,
          geometry_type: kind === "outorga" ? "point" : "polygon",
          status: "ativa",
          color: provider.default_color ?? "#5fbb6f",
          visible_to_users: true,
          last_sync_at: new Date().toISOString(),
        }, { onConflict: "data_source_key" }).select().single();
        if (layerErr) throw new Error(`Erro ao criar camada: ${layerErr.message}`);

        await sb.from("integration_jobs").update({
          status: "processando",
          started_at: new Date().toISOString(),
          storage_path: null,
          geojson_path: null,
          total_features: total,
          processed_features: 0,
          failed_features: 0,
          layer_id: layer.id,
          log: "Removendo feições antigas da camada...",
        }).eq("id", job.id);

        // Limpa feições antigas em lotes
        onProgress?.({ phase: "clearing", processed: 0, total, failed: 0 });
        await clearLayerFeatures(layer.id, (removed) =>
          onProgress?.({ phase: "clearing", processed: removed, total, failed: 0 }));

        await sb.from("integration_jobs").update({
          log: `Parse local concluído: ${total.toLocaleString("pt-BR")} feições. Iniciando lotes...`,
        }).eq("id", job.id);

        // 4) Loop de chunks: envia apenas o slice atual para a edge function
        let offset = 0;
        let totalFailed = 0;
        onProgress?.({ phase: "processing", processed: 0, total, failed: 0 });

        while (offset < total) {
          if (await jobIsCancelled(job.id)) throw new Error("Importação cancelada pelo usuário");

          const chunk = features.slice(offset, offset + CHUNK_SIZE);
          const { data: chunkRes, error: chunkErr } = await sb.functions.invoke(
            "process-shapefile-chunk",
            { body: { job_id: job.id, layer_id: layer.id, features: chunk, offset, total } }
          );
          if (chunkErr) {
            if (offset === 0) throw new Error(`Primeiro lote falhou: ${chunkErr.message}`);
            console.error("Chunk error:", chunkErr);
            totalFailed += chunk.length;
            offset += chunk.length;
            if (offset >= total) break;
            await sleep(CHUNK_DELAY_MS);
            continue;
          }
          if (chunkRes?.cancelled) throw new Error("Importação cancelada pelo usuário");
          totalFailed += chunkRes?.failed ?? 0;
          offset = chunkRes?.nextOffset ?? offset + chunk.length;
          onProgress?.({
            phase: "processing",
            processed: Math.min(offset, total),
            total,
            failed: totalFailed,
          });
          if (!chunkRes?.hasMore) break;
          await sleep(CHUNK_DELAY_MS);
        }

        // 5) Finaliza no banco (vincula CAR, monitoramento, marca sucesso)
        onProgress?.({ phase: "finalizing", processed: total, total, failed: totalFailed });
        const { data: finRes, error: finErr } = await sb.rpc("finalize_layer_import", { _job_id: job.id });
        if (finErr) throw new Error(`Finalização falhou: ${finErr.message}`);
        const result = (finRes ?? {}) as FinalizeResult;

        // 6) Pré-gera os recortes do mapa (zooms 5–12). Falha aqui não invalida a importação:
        // dá para continuar depois pelo botão "Gerar tiles".
        if ((result.features ?? 0) > 0) {
          try {
            await runTilePregeneration(job.id, false, (p) =>
              onProgress?.({ phase: "tiles", processed: p.done, total: p.total, failed: 0 }));
          } catch (e) {
            console.warn("pré-geração de tiles interrompida", e);
          }
        }

        onProgress?.({ phase: "done", processed: total, total, failed: totalFailed });
        return result;
      } catch (e) {
        const msg = (e as Error).message ?? "Erro na importação";
        if (!/cancelada/i.test(msg)) await markJobError(job.id, msg).catch(() => undefined);
        throw e;
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
      qc.invalidateQueries({ queryKey: ["data_layers"] });
      qc.invalidateQueries({ queryKey: ["properties"] });
    },
  });
}

// ---------- importação automática de fontes oficiais (WFS / ArcGIS) ----------

export type RemoteIngestPhase = "starting" | "clearing" | "downloading" | "finalizing" | "tiles" | "done";

export interface RemoteIngestProgress {
  phase: RemoteIngestPhase;
  jobId: string | null;
  /** feições baixadas (downloading), removidas (clearing) ou recortes feitos (tiles) */
  processed: number;
  /** total informado pela fonte (pode ser desconhecido) */
  total: number | null;
  failed: number;
  /** tentativa atual quando a página falhou e está sendo repetida */
  retry?: number;
}

export interface RemoteIngestResult extends FinalizeResult {
  jobId: string;
  layerId: string;
  tilesOk: boolean;
}

class IngestHttpError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function callIngest<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new IngestHttpError("Sessão expirada. Entre novamente.", 401);
  let res: Response;
  try {
    res = await fetch("/api/public/ingest-remote", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new IngestHttpError("Sem conexão com o servidor do GeoTerra.", 0);
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new IngestHttpError(out?.error ?? `Erro ${res.status}`, res.status);
  return out as T;
}

// a fonte oficial às vezes fica minutos fora do ar (ex.: HTTP 522 do car.gov.br):
// esperas de 2 s, 4 s, 8 s ... até 60 s, somando ~5 min antes de desistir
const PAGE_RETRIES = 8;
const backoff = (attempt: number) => Math.min(60_000, 2000 * 2 ** attempt);
// pausa entre páginas que gravaram algo, para o banco (instância Tiny) respirar
const PAGE_PAUSE_MS = 800;
const isRetryable = (e: unknown) =>
  e instanceof IngestHttpError ? (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500) : true;

/**
 * Orquestra a importação automática: start → clear (laço) → page (laço até
 * hasMore=false, com cancelamento e até 3 novas tentativas por página com
 * espera crescente e página menor) → finish → pré-geração de tiles.
 */
export function useRemoteIngest(onProgress?: (p: RemoteIngestProgress) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { provider?: IntegrationProvider; uf?: string | null; resumeJobId?: string }): Promise<RemoteIngestResult> => {
      const emit = (p: RemoteIngestProgress) => onProgress?.(p);
      emit({ phase: "starting", jobId: null, processed: 0, total: null, failed: 0 });
      const resuming = !!input.resumeJobId;
      const start = resuming
        ? await callIngest<{ job_id: string; layer_id: string; page_size: number; offset: number; total: number | null }>({
            action: "resume", job_id: input.resumeJobId,
          })
        : await callIngest<{ job_id: string; layer_id: string; page_size: number; offset?: number; total?: number | null; protocol?: string; years?: number[] | null; uf?: string | null }>({
            action: "start", provider_id: input.provider!.id, uf: input.uf ?? undefined,
          });
      const jobId = start.job_id;
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
      const cancelled = () => new Error("Importação cancelada pelo usuário");

      try {
        // limpeza das feições antigas (não se aplica ao retomar)
        let removed = 0;
        if (!resuming) emit({ phase: "clearing", jobId, processed: 0, total: null, failed: 0 });
        for (let attempt = 0; !resuming;) {
          try {
            const r = await callIngest<{ removed: number; done: boolean; cancelled?: boolean }>({ action: "clear", job_id: jobId });
            if (r.cancelled) throw cancelled();
            removed += r.removed;
            attempt = 0;
            emit({ phase: "clearing", jobId, processed: removed, total: null, failed: 0 });
            if (r.done) break;
          } catch (e) {
            if (/cancelada/i.test((e as Error).message) || !isRetryable(e) || ++attempt > PAGE_RETRIES) throw e;
            await sleep(backoff(attempt - 1));
          }
        }

        // download: por município quando a fonte permite (CAR), senão página a página
        let processed = start.offset ?? 0, failed = 0;
        let total: number | null = start.total ?? null;
        let pageSize = start.page_size || 1000;
        emit({ phase: "downloading", jobId, processed, total, failed });

        const withRetry = async <T,>(fn: () => Promise<T>): Promise<T> => {
          for (let attempt = 0; ; attempt++) {
            try { return await fn(); } catch (e) {
              if (/cancelada/i.test((e as Error).message) || !isRetryable(e) || attempt >= PAGE_RETRIES) throw e;
              if (await jobIsCancelled(jobId)) throw cancelled();
              emit({ phase: "downloading", jobId, processed, total, failed, retry: attempt + 1 });
              await sleep(backoff(attempt));
            }
          }
        };

        let cells: string[] = [];
        const st = start as { protocol?: string; years?: number[] | null; uf?: string | null };
        if (st.protocol === "sicor") {
          // crédito rural: o navegador lê os arquivos do Banco Central e manda as glebas prontas
          const { runSicorIngest } = await import("@/lib/sicor-ingest");
          const r = await runSicorIngest({
            jobId, uf: st.uf ?? input.uf ?? "", years: st.years ?? [],
            call: callIngest, isCancelled: () => jobIsCancelled(jobId), sleep: async (ms) => { await sleep(ms); },
            onProgress: (p) => emit({ phase: "downloading", jobId, processed: p.stage === "enviando" ? p.done : 0, total: p.stage === "enviando" ? p.total : null, failed: p.failed }),
          });
          processed = r.inserted; failed = r.failed; total = r.total;
        } else try {
          cells = (await withRetry(() => callIngest<{ cells: string[] }>({ action: "partitions", job_id: jobId }))).cells ?? [];
        } catch (e) {
          if (/cancelada/i.test((e as Error).message)) throw e;
          cells = []; // sem quadrículas: volta ao modo página a página
        }

        if (st.protocol === "sicor") {
          // já gravado acima
        } else if (cells.length > 0) {
          // ao retomar, confere no banco quem já existe; numa importação nova não há o que conferir
          const dedupe = resuming;
          for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            if (i % 10 === 0 && await jobIsCancelled(jobId)) throw cancelled();
            let offset = 0;
            let size = pageSize;
            for (;;) {
              const r = await withRetry(async () => {
                try {
                  return await callIngest<{ inserted: number; failed: number; returned: number; hasMore: boolean; processed: number; cancelled?: boolean }>({
                    action: "partition_page", job_id: jobId, cell, offset, page_size: size, dedupe,
                    label: `${i + 1}/${cells.length}`,
                  });
                } catch (e) {
                  size = Math.max(250, Math.floor(size / 2)); // fonte lenta: página menor
                  throw e;
                }
              });
              if (r.cancelled) throw cancelled();
              if (r.inserted > 0) await sleep(PAGE_PAUSE_MS);
              processed = Math.max(processed, r.processed);
              failed += r.failed;
              offset += r.returned;
              emit({ phase: "downloading", jobId, processed, total, failed });
              if (!r.hasMore) break;
            }
          }
        } else {
          for (;;) {
            if (await jobIsCancelled(jobId)) throw cancelled();
            let page: { inserted: number; failed: number; offset: number; total: number | null; hasMore: boolean; cancelled?: boolean } | null = null;
            for (let attempt = 0; attempt <= PAGE_RETRIES; attempt++) {
              try {
                page = await callIngest({ action: "page", job_id: jobId, page_size: pageSize });
                break;
              } catch (e) {
                if (!isRetryable(e) || attempt === PAGE_RETRIES) throw e;
                if (await jobIsCancelled(jobId)) throw cancelled();
                // fonte lenta ou fora do ar: tenta de novo com página menor e espera crescente
                pageSize = Math.max(250, Math.floor(pageSize / 2));
                emit({ phase: "downloading", jobId, processed, total, failed, retry: attempt + 1 });
                await sleep(backoff(attempt));
              }
            }
            if (!page || page.cancelled) throw cancelled();
            if (page.inserted > 0) await sleep(PAGE_PAUSE_MS);
            processed = page.offset;
            failed += page.failed;
            total = page.total ?? total;
            emit({ phase: "downloading", jobId, processed, total, failed });
            if (!page.hasMore) break;
          }
        }

        // finalização no banco
        emit({ phase: "finalizing", jobId, processed, total: total ?? processed, failed });
        const fin = await callIngest<FinalizeResult>({ action: "finish", job_id: jobId });
        qc.invalidateQueries({ queryKey: ["integration_jobs"] });

        // recortes do mapa: falha aqui não invalida a importação
        let tilesOk = false;
        if ((fin.features ?? 0) > 0) {
          try {
            emit({ phase: "tiles", jobId, processed: 0, total: null, failed: 0 });
            await runTilePregeneration(jobId, true, (p) =>
              emit({ phase: "tiles", jobId, processed: p.done, total: p.total, failed: 0 }));
            tilesOk = true;
          } catch (e) {
            console.warn("pré-geração de tiles interrompida", e);
          }
        }
        emit({ phase: "done", jobId, processed, total: total ?? processed, failed });
        return { ...fin, jobId, layerId: start.layer_id, tilesOk };
      } catch (e) {
        const msg = (e as Error).message ?? "Erro na importação";
        if (!/cancelada/i.test(msg)) await markJobError(jobId, msg).catch(() => undefined);
        throw e;
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
      qc.invalidateQueries({ queryKey: ["data_layers"] });
      qc.invalidateQueries({ queryKey: ["properties"] });
    },
  });
}

/** Cancela uma importação pelo id (o laço do navegador e a rota checam o status). */
export async function cancelIntegrationJobById(jobId: string) {
  const { error } = await sb.from("integration_jobs").update({
    status: "cancelado",
    error_message: "Cancelado manualmente pelo administrador",
    finished_at: new Date().toISOString(),
  }).eq("id", jobId).in("status", ["pendente", "processando"]);
  if (error) throw error;
}

export interface PropertySearchResult {
  feature_id: string;
  layer_id: string;
  layer_name: string;
  kind: string;
  match_type: string;
  external_id: string | null;
  matriculas: string[] | null;
  ccir: string | null;
  certificacao: string | null;
  denominacao: string | null;
  status_label: string | null;
  municipality: string | null;
  uf: string | null;
  area_ha: number | null;
  bbox: number[] | null;
}

/**
 * Busca um imóvel por código CAR (ou matrícula, CCIR, certificação, nome) pela
 * RPC search_properties — a leitura direta da tabela de feições é bloqueada.
 */
export function useLookupCarFeature() {
  return useMutation({
    mutationFn: async (
      input: string | { q: string; uf?: string | null; municipio?: string | null; limit?: number },
    ): Promise<PropertySearchResult | null> => {
      const q = typeof input === "string" ? { q: input } : input;
      const { data, error } = await sb.rpc("search_properties", {
        _q: q.q.trim(),
        _uf: q.uf ?? null,
        _municipio: q.municipio ?? null,
        _limit: q.limit ?? 1,
      });
      if (error) throw error;
      return ((data ?? []) as PropertySearchResult[])[0] ?? null;
    },
  });
}

// Cancela um job em andamento: marca como 'cancelado' (a edge function que já está rodando
// não pode ser interrompida no meio, mas o job sai da lista de "em processamento" e
// novas atualizações de log são ignoradas pela UI; depois pode ser excluído normalmente).
export function useCancelIntegrationJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (job: IntegrationJob) => {
      if (job.status !== "pendente" && job.status !== "processando") {
        throw new Error("Apenas execuções pendentes ou em processamento podem ser canceladas");
      }
      const { error } = await sb.from("integration_jobs").update({
        status: "cancelado",
        error_message: "Cancelado manualmente pelo administrador",
        finished_at: new Date().toISOString(),
      }).eq("id", job.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
    },
  });
}

// Exclui um job: remove arquivo do storage + feições + camada (se órfã) + o registro do job
export function useDeleteIntegrationJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { job: IntegrationJob; alsoDeleteLayer?: boolean }) => {
      const { job, alsoDeleteLayer = true } = input;

      // 1) Remove arquivo do storage (se existir)
      const filesToRemove = [job.storage_path, job.geojson_path].filter(Boolean) as string[];
      if (filesToRemove.length > 0) {
        await sb.storage.from("integration-uploads").remove(filesToRemove);
      }

      // 2) Remove camada + feições associadas (cascade via FK não existe, então faz manual)
      if (alsoDeleteLayer && job.layer_id) {
        await clearLayerFeatures(job.layer_id);
        await sb.from("data_layers").delete().eq("id", job.layer_id);
      }

      // 3) Remove o job
      const { error } = await sb.from("integration_jobs").delete().eq("id", job.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
      qc.invalidateQueries({ queryKey: ["data_layers"] });
    },
  });
}

// Limpa arquivos órfãos do bucket (que não estão referenciados por nenhum job atual)
export function useCleanupOrphanFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<{ removed: number; kept: number }> => {
      // 1) Lista todos os jobs com storage_path
      const { data: jobs, error: jobsErr } = await sb
        .from("integration_jobs").select("storage_path, geojson_path");
      if (jobsErr) throw jobsErr;
      const referenced = new Set<string>((jobs ?? []).flatMap((j: { storage_path: string | null; geojson_path: string | null }) => (
        [j.storage_path, j.geojson_path].filter(Boolean) as string[]
      )));

      // 2) Lista arquivos do bucket recursivamente
      const allFiles: string[] = [];
      const walk = async (prefix: string) => {
        const { data, error } = await sb.storage.from("integration-uploads").list(prefix, { limit: 1000 });
        if (error) throw error;
        for (const item of data ?? []) {
          const path = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.id) allFiles.push(path); // arquivo
          else await walk(path); // pasta
        }
      };
      await walk("");

      // 3) Remove os que não têm referência
      const orphans = allFiles.filter((p) => !referenced.has(p));
      if (orphans.length > 0) {
        const { error: rmErr } = await sb.storage.from("integration-uploads").remove(orphans);
        if (rmErr) throw rmErr;
      }
      return { removed: orphans.length, kept: allFiles.length - orphans.length };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
    },
  });
}

export interface TileProgress { done: number; total: number; saved: number; finished: boolean }

// Chama o endpoint em lotes até concluir; cada lote continua de onde o anterior parou.
export async function runTilePregeneration(
  jobId: string,
  restart: boolean,
  onProgress?: (p: TileProgress) => void,
  signal?: { cancelled: boolean },
): Promise<TileProgress> {
  let first = true;
  for (;;) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Sessão expirada");
    let res: Response | null = null;
    // body = resposta JSON da rota
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any = {};
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch("/api/public/pregenerate-tiles", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ job_id: jobId, restart: restart && first }),
        });
        body = await res.json().catch(() => ({}));
      } catch {
        res = null;
      }
      // erro de rede ou do servidor (tempo esgotado etc.): espera e tenta de novo
      const retryable = !res || res.status >= 500 || res.status === 429;
      if (res?.ok || !retryable || attempt >= PAGE_RETRIES) break;
      await sleep(backoff(attempt));
    }
    first = false;
    if (!res) throw new Error("Sem conexão com o servidor do GeoTerra.");
    if (!res.ok) throw new Error(body.error ?? `Erro ${res.status}`);
    onProgress?.(body as TileProgress);
    if (body.finished || signal?.cancelled) return body as TileProgress;
  }
}

export function usePregenerateTiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ jobId, restart, onProgress }: {
      jobId: string; restart?: boolean; onProgress?: (p: TileProgress) => void;
    }) => runTilePregeneration(jobId, !!restart, (p) => {
      onProgress?.(p);
      qc.invalidateQueries({ queryKey: ["integration_jobs"] });
    }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["integration_jobs"] }),
  });
}
