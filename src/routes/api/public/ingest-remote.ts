import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import {
  parseRemoteConfig, normalizeUf, layerName, buildWfsUrl, buildArcgisQueryUrl, arcgisLayerUrl,
  checkProviderUrl, buildAllowedHosts, normalizeGeometry, esriGeometryToGeoJSON, areaHa,
  buildDropRegex, cleanProperties, pickMunicipality, pickMunicipalityCode, pickUf, pickAreaHa, kindGeometryType,
  kindCategory, clampPage, shortText, type RemoteConfig,
  supportsMunicipalPartition, ufGridCells, parseCell, geometryBboxCenter, featureInUf, featureExternalId,
} from "@/lib/remote-ingest-core";

// POST /api/public/ingest-remote — importação automática de fontes oficiais (WFS / ArcGIS REST).
//   {action:"start", provider_id, uf?} → cria/atualiza fonte + camada e abre a execução
//   {action:"clear", job_id}           → apaga feições antigas da camada em lotes (~20 s por chamada)
//   {action:"page",  job_id, page_size?} → baixa UMA página a partir de remote_offset e grava
//   {action:"finish", job_id}          → finalize_layer_import (vincula CAR, monitoramento, sucesso)
// O progresso fica em integration_jobs (remote_offset etc.), então cada chamada é curta e o
// navegador orquestra o laço; uma página repetida após falha de rede continua do offset gravado.
// Exige Bearer de um super admin (verificado no próprio handler).

const UUID_RE = /^[0-9a-f-]{36}$/i;
const FETCH_TIMEOUT_MS = 25_000;
const CLEAR_BUDGET_MS = 20_000;
const CLEAR_BATCH = 5000;
// lotes pequenos: o banco atual (instância Tiny) engasga com lotes grandes de polígonos
const INSERT_BATCH = 50;
const MAX_BODY_BYTES = 80 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const STALE_JOB_MS = 2 * 60 * 60_000;

const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "Cache-Control": "no-store" } });

/** Erro com mensagem segura para mostrar ao administrador. */
class IngestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

interface ProviderRow {
  id: string; key: string; name: string; description: string | null; kind: string;
  layer_type: string; layer_kind: string | null; default_color: string | null; status: string;
  config: unknown;
}

interface JobRow {
  id: string; provider_id: string; layer_id: string | null; status: string; uf: string | null;
  remote_offset: number | null; processed_features: number | null; failed_features: number | null;
  total_features: number | null;
}

// ---------- hosts permitidos (cache curto por isolate) -------------------
let hostsCache: { at: number; hosts: Set<string> } | null = null;

async function allowedHosts(admin: Db): Promise<Set<string>> {
  if (hostsCache && Date.now() - hostsCache.at < 5 * 60_000) return hostsCache.hosts;
  const { data, error } = await admin.from("integration_providers").select("config");
  if (error) throw new IngestError("Não foi possível ler a lista de provedores", 500);
  const configs = ((data ?? []) as { config: Record<string, unknown> | null }[])
    .map((r) => r.config)
    .filter((c) => c && (c.protocol === "wfs" || c.protocol === "arcgis" || c.protocol === "sicor"));
  const extra = (process.env.INGEST_EXTRA_HOSTS ?? "").split(",");
  const hosts = buildAllowedHosts(configs, extra);
  hostsCache = { at: Date.now(), hosts };
  return hosts;
}

function assertAllowed(url: string, hosts: Set<string>): URL {
  let u: URL;
  try { u = checkProviderUrl(url); } catch (e) { throw new IngestError((e as Error).message); }
  if (!hosts.has(u.hostname.toLowerCase())) {
    throw new IngestError(`Host ${u.hostname} não está na lista de fontes permitidas`);
  }
  return u;
}

// ---------- busca remota --------------------------------------------------
async function remoteFetch(url: string, hosts: Set<string>): Promise<{ status: number; text: string; type: string }> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    assertAllowed(current, hosts);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: { Accept: "application/json, application/geo+json;q=0.9, */*;q=0.1", "User-Agent": "GeoTerra-Ingest/1.0" },
      });
    } catch (e) {
      clearTimeout(timer);
      if ((e as Error).name === "AbortError") {
        throw new IngestError(`A fonte não respondeu em ${FETCH_TIMEOUT_MS / 1000} s (tempo esgotado). Tente novamente ou use páginas menores.`, 504);
      }
      throw new IngestError("Falha de rede ao acessar a fonte oficial (servidor fora do ar ou recusando conexões).", 502);
    }
    if (res.status >= 300 && res.status < 400) {
      clearTimeout(timer);
      const loc = res.headers.get("location");
      if (!loc) throw new IngestError(`A fonte respondeu com redirecionamento (${res.status}) sem destino`, 502);
      current = new URL(loc, current).toString();
      continue;
    }
    try {
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > MAX_BODY_BYTES) {
        throw new IngestError("A página retornada pela fonte é grande demais. Reduza o tamanho da página.", 502);
      }
      const text = await res.text();
      if (text.length > MAX_BODY_BYTES) {
        throw new IngestError("A página retornada pela fonte é grande demais. Reduza o tamanho da página.", 502);
      }
      return { status: res.status, text, type: res.headers.get("content-type") ?? "" };
    } catch (e) {
      if (e instanceof IngestError) throw e;
      if ((e as Error).name === "AbortError") {
        throw new IngestError(`A fonte demorou mais de ${FETCH_TIMEOUT_MS / 1000} s para enviar os dados. Tente novamente ou use páginas menores.`, 504);
      }
      throw new IngestError("A conexão com a fonte caiu durante o download.", 502);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new IngestError("A fonte redirecionou vezes demais", 502);
}

/** Lê JSON; transforma respostas XML/HTML (ExceptionReport, páginas de erro) em mensagens claras. */
function parseRemote(r: { status: number; text: string }, what: string): Record<string, unknown> {
  const t = r.text.trimStart();
  if (t.startsWith("<")) {
    const m = t.match(/<(?:ows:)?ExceptionText>([\s\S]*?)<\/(?:ows:)?ExceptionText>/i)
      ?? t.match(/<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/i)
      ?? t.match(/<title>([\s\S]*?)<\/title>/i);
    const detail = m ? shortText(m[1]) : `HTTP ${r.status}`;
    throw new IngestError(`${what} recusou a consulta: ${detail}`, 502);
  }
  if (r.status >= 400 && !t.startsWith("{")) {
    throw new IngestError(`${what} respondeu com erro HTTP ${r.status}${t ? `: ${shortText(t, 200)}` : ""}`, 502);
  }
  let body: unknown;
  try { body = JSON.parse(t); } catch {
    throw new IngestError(`${what} devolveu uma resposta que não é JSON válido (HTTP ${r.status}).`, 502);
  }
  if (!body || typeof body !== "object") throw new IngestError(`${what} devolveu uma resposta vazia.`, 502);
  const b = body as Record<string, unknown>;
  const err = b.error as { message?: string; details?: unknown; code?: number } | undefined;
  if (err && typeof err === "object") {
    const det = Array.isArray(err.details) ? err.details.filter((d) => typeof d === "string").join("; ") : "";
    throw new IngestError(`${what} recusou a consulta: ${shortText(`${err.message ?? "erro"}${det ? ` (${det})` : ""}`)}`, 502);
  }
  if (r.status >= 400) throw new IngestError(`${what} respondeu com erro HTTP ${r.status}.`, 502);
  return b;
}

interface RemotePage {
  features: { geometry: unknown; properties: Record<string, unknown> }[];
  total: number | null;
  exceeded: boolean | null;
}

async function fetchWfsPage(cfg: RemoteConfig, uf: string | null, offset: number, count: number, hosts: Set<string>, started: number): Promise<RemotePage> {
  const attempts: (string | undefined)[] = cfg.sort_by ? [cfg.sort_by, undefined] : [undefined];
  let lastErr: unknown;
  for (const sortBy of attempts) {
    if (lastErr && Date.now() - started > 15_000) break; // sem tempo para outra tentativa
    try {
      const r = await remoteFetch(buildWfsUrl(cfg, uf, offset, count, sortBy), hosts);
      const b = parseRemote(r, "O servidor WFS");
      if (!Array.isArray(b.features)) throw new IngestError("O servidor WFS não devolveu uma lista de feições.", 502);
      const nm = typeof b.numberMatched === "number" ? b.numberMatched
        : typeof b.totalFeatures === "number" ? b.totalFeatures : null;
      return {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        features: (b.features as any[]).map((f) => ({ geometry: f?.geometry, properties: f?.properties ?? {} })),
        total: nm, exceeded: null,
      };
    } catch (e) {
      lastErr = e;
      // erros de rede/tempo não melhoram sem sortBy
      if (e instanceof IngestError && e.status !== 502) break;
      if (e instanceof IngestError && /rede|conexão|caiu/.test(e.message)) break;
    }
  }
  throw lastErr;
}

// metadados da camada ArcGIS (campo OID, limite de registros, formatos)
const arcgisMeta = new Map<string, { at: number; oid?: string; max?: number; geojson: boolean; paging: boolean }>();

async function getArcgisMeta(cfg: RemoteConfig, hosts: Set<string>) {
  const key = arcgisLayerUrl(cfg);
  const cached = arcgisMeta.get(key);
  if (cached && Date.now() - cached.at < 30 * 60_000) return cached;
  const meta = { at: Date.now(), oid: undefined as string | undefined, max: undefined as number | undefined, geojson: true, paging: true };
  try {
    const u = new URL(key); u.searchParams.set("f", "json");
    const b = parseRemote(await remoteFetch(u.toString(), hosts), "O servidor ArcGIS");
    if (typeof b.objectIdField === "string") meta.oid = b.objectIdField;
    else if (Array.isArray(b.fields)) {
      const f = (b.fields as { name?: string; type?: string }[]).find((x) => x.type === "esriFieldTypeOID");
      if (f?.name) meta.oid = f.name;
    }
    if (typeof b.maxRecordCount === "number" && b.maxRecordCount > 0) meta.max = b.maxRecordCount;
    if (typeof b.supportedQueryFormats === "string") meta.geojson = /geojson/i.test(b.supportedQueryFormats);
    const adv = b.advancedQueryCapabilities as { supportsPagination?: boolean } | undefined;
    if (adv && adv.supportsPagination === false) meta.paging = false;
  } catch (e) {
    if (e instanceof IngestError && e.status === 504) throw e;
    // sem metadados: segue com padrões
  }
  arcgisMeta.set(key, meta);
  return meta;
}

async function fetchArcgisPage(
  cfg: RemoteConfig, uf: string | null, offset: number, count: number, needTotal: boolean,
  hosts: Set<string>, started: number,
): Promise<RemotePage & { count: number }> {
  const meta = await getArcgisMeta(cfg, hosts);
  if (!meta.paging) throw new IngestError("Este serviço ArcGIS não permite paginação (resultOffset).", 502);
  const n = meta.max ? Math.min(count, meta.max) : count;
  let total: number | null = null;
  if (needTotal) {
    try {
      const b = parseRemote(await remoteFetch(buildArcgisQueryUrl(cfg, uf, { countOnly: true }), hosts), "O servidor ArcGIS");
      if (typeof b.count === "number") total = b.count;
    } catch (e) {
      if (e instanceof IngestError && e.status === 504) throw e;
    }
  }
  const order = meta.oid ?? "OBJECTID";
  const attempts: { format: "geojson" | "json"; orderBy?: string }[] = [];
  if (meta.geojson) attempts.push({ format: "geojson", orderBy: order }, { format: "geojson" });
  attempts.push({ format: "json", orderBy: order }, { format: "json" });
  let lastErr: unknown;
  for (const a of attempts) {
    if (lastErr && Date.now() - started > 15_000) break;
    try {
      const r = await remoteFetch(buildArcgisQueryUrl(cfg, uf, { offset, count: n, ...a }), hosts);
      const b = parseRemote(r, "O servidor ArcGIS");
      if (!Array.isArray(b.features)) throw new IngestError("O servidor ArcGIS não devolveu uma lista de feições.", 502);
      const props = b.properties as { exceededTransferLimit?: boolean } | undefined;
      const exceeded = typeof b.exceededTransferLimit === "boolean" ? b.exceededTransferLimit
        : typeof props?.exceededTransferLimit === "boolean" ? props.exceededTransferLimit : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = b.features as any[];
      const features = a.format === "geojson"
        ? raw.map((f) => ({ geometry: f?.geometry, properties: f?.properties ?? {} }))
        : raw.map((f) => ({ geometry: esriGeometryToGeoJSON(f?.geometry), properties: f?.attributes ?? {} }));
      if (a.format === "json") {
        const sr = b.spatialReference as { wkid?: number; latestWkid?: number } | undefined;
        const wkid = sr?.latestWkid ?? sr?.wkid;
        if (wkid && wkid !== 4326 && wkid !== 4674 && wkid !== 4618) {
          throw new IngestError(`O servidor ArcGIS devolveu coordenadas em EPSG:${wkid} em vez de graus.`, 502);
        }
      }
      return { features, total, exceeded, count: n };
    } catch (e) {
      lastErr = e;
      if (e instanceof IngestError && e.status !== 502) break;
      if (e instanceof IngestError && /rede|conexão|caiu/.test(e.message)) break;
    }
  }
  throw lastErr;
}

// ---------- gravação -------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function insertRows(admin: Db, rows: any[]): Promise<{ inserted: number; failed: number; lastError: string | null }> {
  let inserted = 0, failed = 0;
  let lastError: string | null = null;
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const part = rows.slice(i, i + INSERT_BATCH);
    const { error } = await admin.from("data_layer_features").insert(part);
    if (!error) { inserted += part.length; continue; }
    lastError = error.message;
    // uma geometria ruim, ou polígonos enormes (unidades de conservação) que estouram o tempo
    // do banco, derrubam o lote inteiro: tenta em pedaços cada vez menores, até um por vez
    const tryChunks = async (rowsIn: unknown[], size: number): Promise<void> => {
      for (let j = 0; j < rowsIn.length; j += size) {
        const sub = rowsIn.slice(j, j + size);
        const { error: e2 } = await admin.from("data_layer_features").insert(sub);
        if (!e2) { inserted += sub.length; continue; }
        lastError = e2.message;
        if (size > 1) await tryChunks(sub, 1);
        else failed += 1;
      }
    };
    await tryChunks(part, 10);
  }
  return { inserted, failed, lastError };
}

// ---------- ações ----------------------------------------------------------
async function loadProvider(admin: Db, id: string): Promise<ProviderRow> {
  const { data, error } = await admin.from("integration_providers")
    .select("id, key, name, description, kind, layer_type, layer_kind, default_color, status, config")
    .eq("id", id).maybeSingle();
  if (error) throw new IngestError("Não foi possível ler o provedor", 500);
  if (!data) throw new IngestError("Provedor não encontrado", 404);
  return data as ProviderRow;
}

async function loadJob(admin: Db, id: string): Promise<JobRow> {
  const { data, error } = await admin.from("integration_jobs")
    .select("id, provider_id, layer_id, status, uf, remote_offset, processed_features, failed_features, total_features")
    .eq("id", id).maybeSingle();
  if (error) throw new IngestError("Não foi possível ler a execução", 500);
  if (!data) throw new IngestError("Execução não encontrada", 404);
  return data as JobRow;
}

async function actionStart(admin: Db, userId: string, body: Record<string, unknown>) {
  if (typeof body.provider_id !== "string" || !UUID_RE.test(body.provider_id)) throw new IngestError("provider_id inválido");
  const provider = await loadProvider(admin, body.provider_id);
  if (provider.status !== "ativo") throw new IngestError("Provedor não está ativo");
  let cfg: RemoteConfig;
  try { cfg = parseRemoteConfig(provider.config); } catch (e) { throw new IngestError((e as Error).message); }
  const hosts = await allowedHosts(admin);
  assertAllowed(cfg.url, hosts);

  const uf = cfg.national ? null : normalizeUf(body.uf);
  if (!cfg.national && !uf) throw new IngestError("Selecione uma UF válida");

  // evita duas importações simultâneas da mesma camada
  let running = admin.from("integration_jobs").select("id, started_at")
    .eq("provider_id", provider.id).eq("status", "processando");
  running = uf ? running.eq("uf", uf) : running.is("uf", null);
  const { data: runningJobs } = await running.limit(5);
  const fresh = ((runningJobs ?? []) as { id: string; started_at: string | null }[])
    .filter((j) => j.started_at && Date.now() - new Date(j.started_at).getTime() < STALE_JOB_MS);
  if (fresh.length > 0) {
    throw new IngestError("Já existe uma importação em andamento para esta fonte e UF. Cancele-a ou aguarde.", 409);
  }

  const dsKey = `${provider.key}-${uf ? uf.toLowerCase() : "br"}`;
  const name = layerName(cfg, provider.name, uf);
  const kind = provider.layer_kind ?? "outros";
  const now = new Date().toISOString();

  const { error: dsErr } = await admin.from("data_sources").upsert({
    key: dsKey,
    name,
    description: provider.description,
    source_kind: "geoespacial",
    source_type: "api",
    category: kindCategory(kind),
    status: "ativa",
    enabled: true,
    endpoint_url: cfg.url,
  }, { onConflict: "key" });
  if (dsErr) throw new IngestError(`Falha ao registrar a fonte de dados: ${dsErr.message}`, 500);

  const layerFields = {
    name,
    layer_type: provider.layer_type ?? "outros",
    kind,
    geometry_type: kindGeometryType(kind),
    status: "ativa",
    uf,
    attribution: cfg.attribution ?? null,
  };
  const { data: existing } = await admin.from("data_layers").select("id").eq("data_source_key", dsKey).maybeSingle();
  let layerId: string;
  if (existing?.id) {
    // camada já existe: mantém cor e visibilidade escolhidas pelo administrador
    const { error } = await admin.from("data_layers").update(layerFields).eq("id", existing.id);
    if (error) throw new IngestError(`Falha ao atualizar a camada: ${error.message}`, 500);
    layerId = existing.id;
  } else {
    const { data: created, error } = await admin.from("data_layers").insert({
      ...layerFields,
      data_source_key: dsKey,
      color: provider.default_color ?? "#5fbb6f",
      visible_to_users: true,
    }).select("id").single();
    if (error) throw new IngestError(`Falha ao criar a camada: ${error.message}`, 500);
    layerId = created.id;
  }

  const { data: job, error: jobErr } = await admin.from("integration_jobs").insert({
    provider_id: provider.id,
    triggered_by: userId,
    status: "processando",
    uf,
    source_label: `${cfg.attribution ?? provider.name} — importação automática${uf ? ` (${uf})` : " (Brasil)"}`,
    layer_id: layerId,
    remote_offset: 0,
    processed_features: 0,
    failed_features: 0,
    started_at: now,
    log: "Preparando importação automática...",
  }).select("id").single();
  if (jobErr) throw new IngestError(`Falha ao criar a execução: ${jobErr.message}`, 500);
  return {
    job_id: job.id as string, layer_id: layerId, layer_name: name, page_size: cfg.page_size,
    protocol: cfg.protocol, years: cfg.years ?? null, uf,
  };
}

// Fontes que o navegador lê e filtra sozinho (arquivos do SICOR/Banco Central, centenas de MB):
// o navegador manda as feições prontas em lotes e a rota só valida e grava.
//   {action:"client_rows", job_id, features:[{id, geometry, properties}], log?, total?}
const CLIENT_ROWS_MAX = 500;
const CLIENT_PROPS_MAX = 16_000;
async function actionClientRows(admin: Db, body: Record<string, unknown>) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status === "cancelado") return { cancelled: true, inserted: 0, failed: 0, processed: job.processed_features ?? 0 };
  if (job.status !== "processando") throw new IngestError("A execução não está em andamento", 409);
  const provider = await loadProvider(admin, job.provider_id);
  let cfg: RemoteConfig;
  try { cfg = parseRemoteConfig(provider.config); } catch (e) { throw new IngestError((e as Error).message); }
  if (cfg.protocol !== "sicor") throw new IngestError("Este provedor não aceita envio de feições pelo navegador");
  const list = Array.isArray(body.features) ? body.features : [];
  if (list.length > CLIENT_ROWS_MAX) throw new IngestError(`No máximo ${CLIENT_ROWS_MAX} feições por lote`);
  const log = typeof body.log === "string" ? shortText(body.log, 300) : null;
  const total = Number.isFinite(Number(body.total)) && Number(body.total) > 0 ? Math.floor(Number(body.total)) : null;

  if (list.length === 0) {
    if (log || total) {
      await admin.from("integration_jobs").update({
        ...(log ? { log } : {}), ...(total ? { total_features: total } : {}),
      }).eq("id", job.id);
    }
    return { cancelled: false, inserted: 0, failed: 0, processed: job.processed_features ?? 0 };
  }

  const { data: layer } = await admin.from("data_layers").select("data_source_key").eq("id", job.layer_id!).maybeSingle();
  if (!layer?.data_source_key) throw new IngestError("Camada da execução não encontrada", 404);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = [];
  let failed = 0;
  for (const raw of list as Record<string, unknown>[]) {
    const id = typeof raw?.id === "string" ? raw.id.slice(0, 80) : null;
    const geom = normalizeGeometry(raw?.geometry);
    const props = raw?.properties && typeof raw.properties === "object" && !Array.isArray(raw.properties)
      ? raw.properties as Record<string, unknown> : {};
    if (!id || !geom || JSON.stringify(props).length > CLIENT_PROPS_MAX) { failed++; continue; }
    rows.push({
      layer_id: job.layer_id, data_source_key: layer.data_source_key, external_id: id,
      geometry_geojson: geom, properties_json: props, municipality: null, uf: job.uf,
      area_ha: areaHa(geom),
    });
  }
  const ins = await insertRows(admin, rows);
  failed += ins.failed;
  const processed = (job.processed_features ?? 0) + ins.inserted;
  const failedTotal = (job.failed_features ?? 0) + failed;
  const totalNow = total ?? job.total_features;
  await admin.from("integration_jobs").update({
    processed_features: processed, remote_offset: processed, failed_features: failedTotal,
    ...(total ? { total_features: total } : {}),
    log: log ?? `Gravadas ${processed.toLocaleString("pt-BR")}${totalNow ? `/${totalNow.toLocaleString("pt-BR")}` : ""} glebas.`
      + (ins.lastError ? ` Último erro ao gravar: ${shortText(ins.lastError, 160)}` : ""),
  }).eq("id", job.id);
  return { cancelled: false, inserted: ins.inserted, failed, processed };
}

async function actionClear(admin: Db, user: Db, body: Record<string, unknown>, started: number) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status === "cancelado") return { removed: 0, done: true, cancelled: true };
  if (job.status !== "processando") throw new IngestError("A execução não está em andamento", 409);
  if (!job.layer_id) throw new IngestError("Execução sem camada");
  let removed = 0, done = false;
  while (Date.now() - started < CLEAR_BUDGET_MS) {
    const { data, error } = await user.rpc("clear_layer_features_batch", { _layer_id: job.layer_id, _limit: CLEAR_BATCH });
    if (error) throw new IngestError(`Falha ao limpar feições antigas: ${error.message}`, 500);
    const n = Number(data ?? 0);
    removed += n;
    if (n < CLEAR_BATCH) { done = true; break; }
  }
  await admin.from("integration_jobs").update({
    log: done ? "Feições antigas removidas. Baixando dados da fonte..." : `Removendo feições antigas (${removed.toLocaleString("pt-BR")} nesta etapa)...`,
  }).eq("id", job.id);
  return { removed, done };
}

async function actionPage(admin: Db, body: Record<string, unknown>, started: number) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status === "cancelado") {
    return { inserted: 0, failed: 0, offset: job.remote_offset ?? 0, total: job.total_features, hasMore: false, cancelled: true };
  }
  if (job.status !== "processando") throw new IngestError("A execução não está em andamento", 409);
  if (!job.layer_id) throw new IngestError("Execução sem camada");

  const provider = await loadProvider(admin, job.provider_id);
  let cfg: RemoteConfig;
  try { cfg = parseRemoteConfig(provider.config); } catch (e) { throw new IngestError((e as Error).message); }
  const hosts = await allowedHosts(admin);
  const uf = cfg.national ? null : normalizeUf(job.uf);
  if (!cfg.national && !uf) throw new IngestError("Execução sem UF válida");

  const { data: layer } = await admin.from("data_layers").select("data_source_key").eq("id", job.layer_id).maybeSingle();
  if (!layer?.data_source_key) throw new IngestError("Camada da execução não encontrada", 404);

  const offset = Math.max(0, job.remote_offset ?? 0);
  // o cliente só pode diminuir a página (útil para tentar de novo quando a fonte é lenta)
  const count = Math.min(cfg.page_size, clampPage(body.page_size, cfg.page_size));

  let page: RemotePage;
  let usedCount = count;
  try {
    if (cfg.protocol === "wfs") {
      page = await fetchWfsPage(cfg, uf, offset, count, hosts, started);
    } else {
      const r = await fetchArcgisPage(cfg, uf, offset, count, offset === 0 || job.total_features == null, hosts, started);
      page = r; usedCount = r.count;
    }
  } catch (e) {
    const msg = e instanceof IngestError ? e.message : "Erro inesperado ao consultar a fonte.";
    await admin.from("integration_jobs").update({ log: `Falha ao baixar a partir da feição ${offset.toLocaleString("pt-BR")}: ${msg}` }).eq("id", job.id);
    throw e instanceof IngestError ? e : new IngestError(msg, 502);
  }

  const drop = buildDropRegex(cfg.drop_pattern);
  const pageUf = uf ?? null;
  const names = pageUf && page.features.some((f) => !pickMunicipality(f.properties ?? {}) && pickMunicipalityCode(f.properties ?? {}))
    ? await municipioNames(pageUf) : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = [];
  let failed = 0;
  for (const f of page.features) {
    const geom = normalizeGeometry(f.geometry);
    if (!geom) { failed++; continue; }
    const props = cleanProperties(f.properties, drop);
    rows.push({
      layer_id: job.layer_id,
      data_source_key: layer.data_source_key,
      geometry_geojson: geom,
      properties_json: props,
      municipality: municipalityOf(props, names),
      uf: uf ?? pickUf(props),
      area_ha: pickAreaHa(props) ?? areaHa(geom),
    });
  }
  const ins = await insertRows(admin, rows);
  failed += ins.failed;

  const returned = page.features.length;
  const newOffset = offset + returned;
  const total = page.total ?? job.total_features ?? null;
  let hasMore: boolean;
  if (returned === 0) hasMore = false;
  else if (total != null) hasMore = newOffset < total;
  else if (page.exceeded != null) hasMore = page.exceeded;
  else hasMore = true; // sem total informado: segue até vir uma página vazia

  const processed = (job.processed_features ?? 0) + returned;
  const failedTotal = (job.failed_features ?? 0) + failed;
  const totalTxt = total != null ? `/${total.toLocaleString("pt-BR")}` : "";
  await admin.from("integration_jobs").update({
    remote_offset: newOffset,
    processed_features: processed,
    failed_features: failedTotal,
    total_features: total ?? (hasMore ? null : newOffset),
    log: `Baixadas ${newOffset.toLocaleString("pt-BR")}${totalTxt} feições${failedTotal > 0 ? ` (${failedTotal.toLocaleString("pt-BR")} com erro${ins.lastError ? `; último: ${shortText(ins.lastError, 120)}` : ""})` : ""}.`,
  }).eq("id", job.id);

  return { inserted: ins.inserted, failed, offset: newOffset, total, hasMore, page_size: usedCount };
}

// ---------- importação por município (CAR) ----------------------------------
// Paginar o estado inteiro com startIndex fica cada vez mais lento no GeoServer do SICAR
// (ele percorre tudo o que vem antes). Por município as páginas são pequenas e rápidas, e
// ao retomar dá para pular os municípios que já estão completos.

async function loadPartitionContext(admin: Db, body: Record<string, unknown>) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (!job.layer_id) throw new IngestError("Execução sem camada");
  const provider = await loadProvider(admin, job.provider_id);
  let cfg: RemoteConfig;
  try { cfg = parseRemoteConfig(provider.config); } catch (e) { throw new IngestError((e as Error).message); }
  const uf = normalizeUf(job.uf);
  return { job, cfg, uf };
}

async function actionPartitions(admin: Db, body: Record<string, unknown>) {
  const { cfg, uf } = await loadPartitionContext(admin, body);
  if (!supportsMunicipalPartition(cfg) || !uf) return { cells: [] };
  return { cells: ufGridCells(uf) };
}

// Nomes dos municípios (IBGE), para fontes que trazem só o código (ex.: SIGEF). A busca por
// matrícula usa o nome do município, então ele precisa estar gravado.
const IBGE_HOST = "servicodados.ibge.gov.br";
const muniNamesCache = new Map<string, Record<string, string>>();
async function municipioNames(uf: string): Promise<Record<string, string>> {
  const hit = muniNamesCache.get(uf);
  if (hit) return hit;
  try {
    const r = await remoteFetch(`https://${IBGE_HOST}/api/v1/localidades/estados/${uf}/municipios`, new Set([IBGE_HOST]));
    const list = JSON.parse(r.text) as { id?: number; nome?: string }[];
    const map: Record<string, string> = {};
    for (const m of Array.isArray(list) ? list : []) if (m.id && m.nome) map[String(m.id)] = m.nome;
    if (Object.keys(map).length > 0) muniNamesCache.set(uf, map);
    return map;
  } catch {
    return {}; // sem o IBGE a importação segue; o nome fica vazio
  }
}
function municipalityOf(props: Record<string, unknown>, names: Record<string, string> | null): string | null {
  const byName = pickMunicipality(props);
  if (byName) return byName;
  const code = pickMunicipalityCode(props);
  return code && names ? names[code] ?? null : null;
}

async function existingAmong(admin: Db, layerId: string, codes: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < codes.length; i += 150) {
    const { data, error } = await admin.from("data_layer_features").select("external_id")
      .eq("layer_id", layerId).in("external_id", codes.slice(i, i + 150));
    if (error) throw new IngestError("Não foi possível conferir as feições já gravadas", 500);
    for (const r of (data ?? []) as { external_id: string | null }[]) if (r.external_id) out.add(r.external_id);
  }
  return out;
}

async function actionPartitionPage(admin: Db, body: Record<string, unknown>, started: number) {
  const { job, cfg, uf } = await loadPartitionContext(admin, body);
  if (job.status === "cancelado") return { cancelled: true, inserted: 0, failed: 0, returned: 0, hasMore: false, processed: job.processed_features ?? 0 };
  if (job.status !== "processando") throw new IngestError("A execução não está em andamento", 409);
  const cell = parseCell(body.cell);
  if (!uf || !cell || !supportsMunicipalPartition(cfg)) throw new IngestError("Quadrícula inválida");
  const offset = Math.max(0, Math.floor(Number(body.offset) || 0));
  const count = Math.min(cfg.page_size, clampPage(body.page_size, cfg.page_size));
  const dedupe = body.dedupe === true;

  const { data: layer } = await admin.from("data_layers").select("data_source_key").eq("id", job.layer_id!).maybeSingle();
  if (!layer?.data_source_key) throw new IngestError("Camada da execução não encontrada", 404);
  const hosts = await allowedHosts(admin);

  let b: Record<string, unknown>;
  try {
    const r = await remoteFetch(buildWfsUrl(cfg, uf, offset, count, cfg.sort_by, { bbox: cell }), hosts);
    b = parseRemote(r, "O servidor WFS");
  } catch (e) {
    const msg = e instanceof IngestError ? e.message : "Erro inesperado ao consultar a fonte.";
    await admin.from("integration_jobs").update({ log: `Falha na quadrícula ${body.label ?? ""}: ${msg}` }).eq("id", job.id);
    throw e instanceof IngestError ? e : new IngestError(msg, 502);
  }
  if (!Array.isArray(b.features)) throw new IngestError("O servidor WFS não devolveu uma lista de feições.", 502);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const feats = (b.features as any[]).map((f) => ({ geometry: f?.geometry, properties: (f?.properties ?? {}) as Record<string, unknown> }));

  // cada imóvel pertence à quadrícula que contém o centro do seu retângulo (evita repetir
  // quem cruza a divisa entre quadrículas) e precisa ser da UF (prefixo do código)
  const [x0, y0, x1, y1] = cell;
  const mine = feats.filter((f) => {
    if (!featureInUf(cfg, uf, f.properties)) return false;
    const c = geometryBboxCenter(f.geometry);
    return !!c && c[0] >= x0 && c[0] < x1 && c[1] >= y0 && c[1] < y1;
  });
  const ids = mine.map((f) => featureExternalId(f.properties)).filter((x): x is string => !!x);
  const seen = dedupe && ids.length > 0 ? await existingAmong(admin, job.layer_id!, ids) : null;
  const drop = buildDropRegex(cfg.drop_pattern);
  const names = mine.some((f) => !pickMunicipality(f.properties) && pickMunicipalityCode(f.properties))
    ? await municipioNames(uf) : null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: any[] = [];
  let failed = 0;
  let badSample: string | null = null;
  for (const f of mine) {
    const fid = featureExternalId(f.properties);
    if (seen && fid && seen.has(fid)) continue;
    const geom = normalizeGeometry(f.geometry);
    if (!geom) {
      failed++;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = f.geometry as any;
      badSample ??= `geometria recusada: tipo=${g?.type ?? "nula"} início=${JSON.stringify(g?.coordinates ?? null).slice(0, 90)}`;
      continue;
    }
    const props = cleanProperties(f.properties, drop);
    rows.push({
      layer_id: job.layer_id, data_source_key: layer.data_source_key, geometry_geojson: geom,
      properties_json: props, municipality: municipalityOf(props, names), uf,
      area_ha: pickAreaHa(props) ?? areaHa(geom),
    });
  }
  const ins = await insertRows(admin, rows);
  failed += ins.failed;
  const processed = (job.processed_features ?? 0) + ins.inserted;
  const failedTotal = (job.failed_features ?? 0) + failed;
  const totalTxt = job.total_features ? `/${job.total_features.toLocaleString("pt-BR")}` : "";
  const cellTxt = typeof body.label === "string" ? ` · quadrícula ${shortText(body.label, 20)}` : "";
  if (ins.inserted > 0 || offset === 0 || failed > 0) {
    const errTxt = (ins.lastError ? ` Último erro ao gravar: ${shortText(ins.lastError, 160)}` : "")
      + (badSample ? ` ${badSample}` : "");
    await admin.from("integration_jobs").update({
      processed_features: processed, remote_offset: processed, failed_features: failedTotal,
      log: `Gravadas ${processed.toLocaleString("pt-BR")}${totalTxt} feições${cellTxt}.${errTxt}`,
    }).eq("id", job.id);
  }
  void started;
  return { inserted: ins.inserted, failed, returned: feats.length, hasMore: feats.length >= count, processed, page_size: count };
}

// Retoma uma importação que parou com erro (ex.: a fonte ficou fora do ar) a partir de
// remote_offset, sem apagar o que já foi gravado.
async function actionResume(admin: Db, body: Record<string, unknown>) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status !== "erro" && job.status !== "cancelado") throw new IngestError("Só dá para retomar uma execução que parou com erro ou foi cancelada", 409);
  if (!job.layer_id || !(job.remote_offset && job.remote_offset > 0)) throw new IngestError("Esta execução não tem progresso salvo para retomar", 409);
  {
    const p = await loadProvider(admin, job.provider_id);
    if ((p.config as { protocol?: string } | null)?.protocol === "sicor") {
      throw new IngestError("A importação do crédito rural não pode ser retomada: importe de novo (ela recomeça do zero).", 409);
    }
  }
  const { data: busy } = await admin.from("integration_jobs").select("id")
    .eq("provider_id", job.provider_id).eq("status", "processando").limit(1);
  if (busy && busy.length > 0) throw new IngestError("Já existe uma importação deste provedor em andamento", 409);
  const provider = await loadProvider(admin, job.provider_id);
  let cfg: RemoteConfig;
  try { cfg = parseRemoteConfig(provider.config); } catch (e) { throw new IngestError((e as Error).message); }
  await admin.from("integration_jobs").update({
    status: "processando", error_message: null, finished_at: null,
    log: `Retomando a partir da feição ${job.remote_offset.toLocaleString("pt-BR")}...`,
  }).eq("id", job.id);
  return { job_id: job.id, layer_id: job.layer_id, page_size: cfg.page_size, offset: job.remote_offset, total: job.total_features };
}

async function actionFinish(admin: Db, user: Db, body: Record<string, unknown>) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status === "cancelado") throw new IngestError("Importação cancelada pelo usuário", 409);
  await admin.from("integration_jobs").update({ log: "Finalizando: vinculando imóveis e rodando monitoramento..." }).eq("id", job.id);
  // service role: a rota já exigiu super admin, e camadas grandes (ex.: CAR do PR, 550 mil
  // imóveis) passam do limite de tempo das consultas do papel "authenticated"
  void user;
  const { data, error } = await admin.rpc("finalize_layer_import", { _job_id: job.id });
  if (error) throw new IngestError(`Falha ao finalizar a importação: ${error.message}`, 500);
  return data ?? {};
}

// Crédito rural: o mesmo talhão aparece de novo em outro ano (outra operação sobre a mesma
// gleba). Em vez de gravar outro polígono igual, junta as operações na gleba já gravada.
//   {action:"client_append", job_id, items:[{id, operacoes:[...]}]}
interface SicorOp {
  ano?: number; ref_bacen?: string; emissao?: string; vencimento?: string; valor?: number;
  finalidade?: string | null; produto?: string | null; [k: string]: unknown;
}
const brDate = (s?: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s ?? "");
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
};
function sicorSummary(ops: SicorOp[]): Record<string, unknown> {
  const list = [...ops].sort((a, b) => (b.ano ?? 0) - (a.ano ?? 0)
    || ((brDate(b.emissao)?.getTime() ?? 0) - (brDate(a.emissao)?.getTime() ?? 0)));
  const total = list.reduce((s, o) => s + (Number(o.valor) || 0), 0);
  const last = list[0];
  const venc = list.map((o) => brDate(o.vencimento)).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
  const prods = [...new Set(list.map((o) => o.produto).filter(Boolean))].slice(0, 6);
  return {
    nome: "Gleba financiada" + (last?.produto ? ` — ${last.produto}` : ""),
    situacao: ["Vigente", last?.finalidade].filter(Boolean).join(" · "),
    "Operações vigentes": list.length,
    "Valor financiado": total.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }),
    "Última operação": last ? `${last.finalidade ?? ""} ${last.produto ?? ""} (${last.ano})`.trim() : null,
    "Vence até": venc ? venc.toLocaleDateString("pt-BR") : null,
    Produtos: prods.join(", "),
    ultimo_ano: last?.ano ?? null,
    valor_total: Math.round(total * 100) / 100,
    vigente_ate: venc ? venc.toISOString().slice(0, 10) : null,
    operacoes: list.slice(0, 40),
  };
}
async function actionClientAppend(admin: Db, body: Record<string, unknown>) {
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) throw new IngestError("job_id inválido");
  const job = await loadJob(admin, body.job_id);
  if (job.status !== "processando") throw new IngestError("A execução não está em andamento", 409);
  const items = (Array.isArray(body.items) ? body.items : []) as { id?: unknown; operacoes?: unknown }[];
  if (items.length > 300) throw new IngestError("No máximo 300 itens por lote");
  const byId = new Map<string, SicorOp[]>();
  for (const it of items) {
    if (typeof it?.id !== "string" || !Array.isArray(it.operacoes)) continue;
    const prev = byId.get(it.id.slice(0, 80)) ?? [];
    byId.set(it.id.slice(0, 80), prev.concat(it.operacoes as SicorOp[]));
  }
  if (!byId.size) return { updated: 0, missing: 0 };
  const { data, error } = await admin.from("data_layer_features").select("id, external_id, properties_json")
    .eq("layer_id", job.layer_id!).in("external_id", [...byId.keys()]);
  if (error) throw new IngestError("Não foi possível ler as glebas já gravadas", 500);
  let updated = 0;
  for (const row of (data ?? []) as { id: string; external_id: string; properties_json: Record<string, unknown> | null }[]) {
    const extra = byId.get(row.external_id) ?? [];
    const cur = (Array.isArray(row.properties_json?.operacoes) ? row.properties_json!.operacoes : []) as SicorOp[];
    const seen = new Set(cur.map((o) => `${o.ref_bacen}|${o.emissao}|${o.valor}|${o.produto}`));
    const merged = cur.concat(extra.filter((o) => {
      const k = `${o.ref_bacen}|${o.emissao}|${o.valor}|${o.produto}`;
      if (seen.has(k)) return false; seen.add(k); return true;
    }));
    if (merged.length === cur.length) continue;
    const { error: e2 } = await admin.from("data_layer_features").update({ properties_json: sicorSummary(merged) }).eq("id", row.id);
    if (!e2) updated++;
  }
  return { updated, missing: byId.size - (data?.length ?? 0) };
}

// Envio de glebas do SICOR a partir da página de dados abertos do Banco Central: o site do
// BCB recusa downloads feitos por servidor, então o navegador do super admin baixa os arquivos
// lá mesmo e manda as glebas para cá. Essa página não tem a sessão do GeoTerra, por isso o
// envio usa um código de uso único gravado na própria execução (integration_jobs.storage_path
// = "upload-token:<código>"), aceito só enquanto ela está em andamento e só para client_rows.
const UPLOAD_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
// O envio por código não usa cookie nem sessão (só o código de uso único), então liberar a
// leitura da resposta para qualquer origem não abre nada além do que o código já permite.
// (A hospedagem não repassa o Origin de forma confiável nem entrega OPTIONS à rota; o envio
// é feito como requisição simples, com Content-Type text/plain.)
function uploadCors(_request: Request): Record<string, string> {
  return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "600" };
}
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function handleTokenUpload(request: Request): Promise<Response> {
  const cors = uploadCors(request);
  const reply = (b: unknown, status = 200) => Response.json(b, { status, headers: { "Cache-Control": "no-store", ...cors } });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object") throw new Error();
    body = parsed as Record<string, unknown>;
  } catch { return reply({ error: "JSON inválido" }, 400); }
  const tok = typeof body.upload_token === "string" ? body.upload_token : "";
  if ((body.action !== "client_rows" && body.action !== "client_append") || !UPLOAD_TOKEN_RE.test(tok)) return reply({ error: "Não autenticado" }, 401);
  if (typeof body.job_id !== "string" || !UUID_RE.test(body.job_id)) return reply({ error: "job_id inválido" }, 400);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin as Db;
  const { data: job } = await admin.from("integration_jobs").select("storage_path, status").eq("id", body.job_id).maybeSingle();
  if (!job?.storage_path || job.status !== "processando" || !sameText(String(job.storage_path), `upload-token:${tok}`)) {
    return reply({ error: "Código de envio inválido ou execução encerrada" }, 401);
  }
  try {
    return reply(body.action === "client_append" ? await actionClientAppend(admin, body) : await actionClientRows(admin, body));
  } catch (e) {
    if (e instanceof IngestError) return reply({ error: e.message }, e.status);
    console.error("ingest-remote upload", e);
    return reply({ error: "Erro interno na importação. Tente novamente." }, 500);
  }
}

export const Route = createFileRoute("/api/public/ingest-remote")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => new Response(null, { status: 204, headers: uploadCors(request) }),
      POST: async ({ request }) => {
        const started = Date.now();
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        if (!token) return handleTokenUpload(request);
        const url = process.env.SUPABASE_URL!;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
        const user: Db = createClient(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: claims } = await user.auth.getClaims(token);
        const userId = claims?.claims?.sub as string | undefined;
        if (!userId) return json({ error: "Não autenticado" }, 401);
        const { data: isAdmin } = await user.rpc("is_super_admin");
        if (!isAdmin) return json({ error: "Apenas super admin" }, 403);

        let body: Record<string, unknown>;
        try {
          const parsed = await request.json();
          if (!parsed || typeof parsed !== "object") throw new Error();
          body = parsed as Record<string, unknown>;
        } catch { return json({ error: "JSON inválido" }, 400); }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as Db;
        try {
          switch (body.action) {
            case "start": return json(await actionStart(admin, userId, body));
            case "clear": return json(await actionClear(admin, user, body, started));
            case "page": return json(await actionPage(admin, body, started));
            case "finish": return json(await actionFinish(admin, user, body));
            case "resume": return json(await actionResume(admin, body));
            case "partitions": return json(await actionPartitions(admin, body));
            case "partition_page": return json(await actionPartitionPage(admin, body, started));
            case "client_rows": return json(await actionClientRows(admin, body));
            default: return json({ error: "Ação inválida (use start, clear, page ou finish)" }, 400);
          }
        } catch (e) {
          if (e instanceof IngestError) return json({ error: e.message }, e.status);
          console.error("ingest-remote", e);
          return json({ error: "Erro interno na importação. Tente novamente." }, 500);
        }
      },
    },
  },
});
