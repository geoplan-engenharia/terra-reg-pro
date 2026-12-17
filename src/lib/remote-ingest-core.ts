// Funções puras da importação automática de fontes oficiais (WFS / ArcGIS REST).
// Sem dependências de rede ou de banco: usadas pela rota /api/public/ingest-remote.

export const UF_IBGE: Record<string, number> = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17,
  MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29,
  MG: 31, ES: 32, RJ: 33, SP: 35,
  PR: 41, SC: 42, RS: 43,
  MS: 50, MT: 51, GO: 52, DF: 53,
};
export const UF_SIGLAS = Object.keys(UF_IBGE).sort();

// Rótulos em português dos tipos de camada (data_layers.kind)
export const KIND_LABELS: Record<string, string> = {
  car: "CAR",
  sigef: "SIGEF",
  snci: "SNCI",
  embargo: "Embargo",
  auto_infracao: "Auto de infração",
  desmatamento: "Desmatamento",
  alerta_desmatamento: "Alerta de desmatamento",
  uc: "Unidade de conservação",
  terra_indigena: "Terra indígena",
  quilombola: "Quilombola",
  assentamento: "Assentamento",
  outorga: "Outorga de água",
  credito_rural: "Crédito rural",
  supressao: "Supressão de vegetação",
  manejo: "Plano de manejo",
  uso_solo: "Uso do solo",
  outros: "Outros",
};

export function isRemoteProvider(p: { config?: Record<string, unknown> | null }): boolean {
  const proto = p.config?.protocol;
  return proto === "wfs" || proto === "arcgis";
}

export type RemoteProtocol = "wfs" | "arcgis";
export type UfFilterFormat = "ibge" | "sigla" | "car_prefix";

export interface RemoteConfig {
  protocol: RemoteProtocol;
  url: string;
  type_name?: string;
  srs?: string;
  uf_filter?: { field: string; format: UfFilterFormat };
  national: boolean;
  page_size: number;
  name_template: string;
  attribution?: string;
  drop_pattern?: string;
  sort_by?: string;
}

export const MIN_PAGE = 50;
export const MAX_PAGE = 2000;

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_.:]{0,62}$/;
const TYPENAME_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

export function clampPage(n: unknown, fallback = 1000): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return fallback;
  return Math.min(MAX_PAGE, Math.max(MIN_PAGE, v));
}

/** Lê e valida o `config` jsonb do provedor. Lança Error com mensagem em português. */
export function parseRemoteConfig(raw: unknown): RemoteConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const protocol = c.protocol;
  if (protocol !== "wfs" && protocol !== "arcgis") {
    throw new Error("Provedor sem protocolo de importação automática (wfs/arcgis)");
  }
  const url = typeof c.url === "string" ? c.url.trim() : "";
  if (!url) throw new Error("Provedor sem URL configurada");
  const typeName = typeof c.type_name === "string" ? c.type_name.trim() : undefined;
  if (protocol === "wfs" && (!typeName || !TYPENAME_RE.test(typeName))) {
    throw new Error("Provedor WFS sem type_name válido");
  }
  let ufFilter: RemoteConfig["uf_filter"];
  const uf = c.uf_filter as { field?: unknown; format?: unknown } | undefined;
  if (uf && typeof uf === "object") {
    const field = typeof uf.field === "string" ? uf.field : "";
    const format = uf.format;
    if (!FIELD_RE.test(field)) throw new Error("Campo de filtro por UF inválido no provedor");
    if (format !== "ibge" && format !== "sigla" && format !== "car_prefix") {
      throw new Error("Formato de filtro por UF inválido no provedor");
    }
    ufFilter = { field, format };
  }
  const national = c.national === true;
  if (!national && !ufFilter) throw new Error("Provedor estadual sem filtro de UF configurado");
  const sortBy = typeof c.sort_by === "string" && FIELD_RE.test(c.sort_by) ? c.sort_by : undefined;
  return {
    protocol,
    url,
    type_name: typeName,
    srs: typeof c.srs === "string" ? c.srs : undefined,
    uf_filter: ufFilter,
    national,
    page_size: clampPage(c.page_size, 1000),
    name_template: typeof c.name_template === "string" && c.name_template.trim()
      ? c.name_template : "{NOME} — {UF}",
    attribution: typeof c.attribution === "string" ? c.attribution : undefined,
    drop_pattern: typeof c.drop_pattern === "string" ? c.drop_pattern : undefined,
    sort_by: sortBy,
  };
}

export function normalizeUf(uf: unknown): string | null {
  if (typeof uf !== "string") return null;
  const u = uf.trim().toUpperCase();
  return u in UF_IBGE ? u : null;
}

export function layerName(cfg: RemoteConfig, providerName: string, uf: string | null): string {
  return cfg.name_template
    .replace(/\{UF\}/g, uf ?? "Brasil")
    .replace(/\{NOME\}/g, providerName);
}

/** Filtro por UF: CQL (GeoServer) e cláusula WHERE (ArcGIS). UF já validada. */
export function ufFilterClause(cfg: RemoteConfig, uf: string | null): string | null {
  if (cfg.national || !cfg.uf_filter || !uf) return null;
  const { field, format } = cfg.uf_filter;
  switch (format) {
    case "ibge": return `${field}=${UF_IBGE[uf]}`;
    case "sigla": return `${field}='${uf}'`;
    case "car_prefix": return `${field} LIKE '${uf}-%'`;
  }
}

/** Código IBGE de município (7 dígitos) usado para particionar o CAR por município. */
export const MUNI_RE = /^\d{7}$/;

/** O provedor aceita importação por município? (CAR: código começa com UF-IBGE-) */
export function supportsMunicipalPartition(cfg: RemoteConfig): boolean {
  return cfg.protocol === "wfs" && !cfg.national && cfg.uf_filter?.format === "car_prefix";
}

export function buildWfsUrl(
  cfg: RemoteConfig, uf: string | null, offset: number, count: number, sortBy?: string,
  opts: { municipio?: string; hits?: boolean } = {},
): string {
  const u = new URL(cfg.url);
  const p = u.searchParams;
  p.set("service", "WFS");
  p.set("version", "2.0.0");
  p.set("request", "GetFeature");
  p.set("typeNames", cfg.type_name!);
  p.set("outputFormat", "application/json");
  p.set("srsName", "EPSG:4326");
  if (opts.hits) {
    p.set("resultType", "hits");
  } else {
    p.set("count", String(count));
    p.set("startIndex", String(offset));
  }
  if (sortBy) p.set("sortBy", sortBy);
  const cql = opts.municipio && uf && cfg.uf_filter && MUNI_RE.test(opts.municipio)
    ? `${cfg.uf_filter.field} LIKE '${uf}-${opts.municipio}-%'`
    : ufFilterClause(cfg, uf);
  if (cql) p.set("CQL_FILTER", cql);
  return u.toString();
}

export function arcgisLayerUrl(cfg: RemoteConfig): string {
  return cfg.url.replace(/\/+$/, "").replace(/\/query$/i, "");
}

export function buildArcgisQueryUrl(
  cfg: RemoteConfig, uf: string | null, opts: {
    offset?: number; count?: number; orderBy?: string; format?: "geojson" | "json"; countOnly?: boolean;
  },
): string {
  const u = new URL(arcgisLayerUrl(cfg) + "/query");
  const p = u.searchParams;
  p.set("where", ufFilterClause(cfg, uf) ?? "1=1");
  if (opts.countOnly) {
    p.set("returnCountOnly", "true");
    p.set("f", "json");
    return u.toString();
  }
  p.set("outFields", "*");
  p.set("returnGeometry", "true");
  p.set("outSR", "4326");
  p.set("f", opts.format ?? "geojson");
  p.set("resultOffset", String(opts.offset ?? 0));
  p.set("resultRecordCount", String(opts.count ?? 1000));
  if (opts.orderBy) p.set("orderByFields", opts.orderBy);
  return u.toString();
}

// ---------- hosts permitidos (anti-SSRF) ------------------------------
const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-f:]+\]?$/i;

/** Valida a forma da URL de um provedor: https, porta padrão, sem credenciais, host público. */
export function checkProviderUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("URL do provedor inválida"); }
  if (u.protocol !== "https:") throw new Error("A URL do provedor precisa usar https");
  if (u.username || u.password) throw new Error("URL do provedor não pode conter credenciais");
  if (u.port && u.port !== "443" && u.port !== "8443") throw new Error("Porta não permitida na URL do provedor");
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || IP_RE.test(h) || h === "localhost" || /\.(local|internal|localhost)$/.test(h)) {
    throw new Error("Host do provedor não permitido");
  }
  return u;
}

/**
 * Lista de hosts permitidos derivada dos provedores cadastrados. Por padrão só
 * domínios .gov.br entram; outros podem ser liberados por INGEST_EXTRA_HOSTS.
 */
export function buildAllowedHosts(configs: unknown[], extra: string[] = []): Set<string> {
  const out = new Set<string>();
  const extraSet = new Set(extra.map((h) => h.trim().toLowerCase()).filter(Boolean));
  for (const raw of configs) {
    const url = (raw as { url?: unknown } | null)?.url;
    if (typeof url !== "string") continue;
    try {
      const h = checkProviderUrl(url).hostname.toLowerCase();
      if (h.endsWith(".gov.br") || extraSet.has(h)) out.add(h);
    } catch { /* ignora URLs inválidas */ }
  }
  return out;
}

// ---------- geometria --------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyGeom = { type: string; coordinates?: any; geometries?: AnyGeom[] };

const GEOM_TYPES = new Set(["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"]);
const r7 = (n: number) => Math.round(n * 1e7) / 1e7;

function firstPosition(c: unknown): [number, number] | null {
  let cur = c;
  while (Array.isArray(cur) && Array.isArray(cur[0])) cur = cur[0];
  if (Array.isArray(cur) && typeof cur[0] === "number" && typeof cur[1] === "number") return [cur[0], cur[1]];
  return null;
}

/**
 * Normaliza a geometria: tira Z/M, arredonda a 7 casas, corrige ordem lat/lon
 * invertida (alguns WFS 2.0 devolvem y,x em EPSG:4326) e rejeita coordenadas
 * fora de graus (ex.: projeção métrica). Retorna null se inválida.
 */
export function normalizeGeometry(g: unknown): AnyGeom | null {
  const geom = g as AnyGeom | null;
  if (!geom || typeof geom !== "object" || !GEOM_TYPES.has(geom.type) || geom.coordinates == null) return null;
  const p0 = firstPosition(geom.coordinates);
  if (!p0) return null;
  // Latitude no Brasil nunca passa de -34; se o "y" está abaixo disso e o "x"
  // cabe numa latitude, os eixos vieram trocados.
  const swap = p0[1] < -34.5 && p0[1] >= -180 && p0[0] >= -35 && p0[0] <= 10;
  let bad = false;
  const fix = (c: unknown): unknown => {
    if (!Array.isArray(c)) { bad = true; return c; }
    if (typeof c[0] === "number") {
      let x = Number(c[0]), y = Number(c[1]);
      if (swap) [x, y] = [y, x];
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) bad = true;
      return [r7(x), r7(y)];
    }
    return c.map(fix);
  };
  const coordinates = fix(geom.coordinates);
  if (bad) return null;
  return { type: geom.type, coordinates };
}

function ringAreaM2(ring: number[][]): number {
  const R = 6378137;
  const toRad = (d: number) => (d * Math.PI) / 180;
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[i + 1];
    area += toRad(lon2 - lon1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((area * R * R) / 2);
}

/** Área aproximada (esférica) em hectares; descontando buracos. Null para pontos/linhas. */
export function areaHa(geom: AnyGeom | null): number | null {
  if (!geom) return null;
  try {
    const poly = (rings: number[][][]) =>
      rings.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringAreaM2(r), 0);
    let m2 = 0;
    if (geom.type === "Polygon") m2 = poly(geom.coordinates);
    else if (geom.type === "MultiPolygon") for (const p of geom.coordinates) m2 += poly(p);
    else return null;
    return Math.round((Math.max(0, m2) / 10000) * 10000) / 10000;
  } catch { return null; }
}

// ---------- Esri JSON -> GeoJSON (quando o servidor não aceita f=geojson) ----
function signedArea(ring: number[][]): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += (ring[i + 1][0] - ring[i][0]) * (ring[i + 1][1] + ring[i][1]);
  return s; // > 0 = horário (anel externo no padrão Esri)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function esriGeometryToGeoJSON(g: any): AnyGeom | null {
  if (!g || typeof g !== "object") return null;
  if (typeof g.x === "number" && typeof g.y === "number") return { type: "Point", coordinates: [g.x, g.y] };
  if (Array.isArray(g.points)) return { type: "MultiPoint", coordinates: g.points };
  if (Array.isArray(g.paths)) {
    return g.paths.length === 1
      ? { type: "LineString", coordinates: g.paths[0] }
      : { type: "MultiLineString", coordinates: g.paths };
  }
  if (Array.isArray(g.rings)) {
    const polys: number[][][][] = [];
    for (const ring of g.rings as number[][][]) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (signedArea(ring) >= 0 || polys.length === 0) polys.push([ring]);
      else polys[polys.length - 1].push(ring);
    }
    if (polys.length === 0) return null;
    return polys.length === 1
      ? { type: "Polygon", coordinates: polys[0] }
      : { type: "MultiPolygon", coordinates: polys };
  }
  return null;
}

// ---------- propriedades -----------------------------------------------
/** Monta o regex de campos com dado pessoal (sempre inclui cpf/cnpj). */
export function buildDropRegex(pattern?: string): RegExp {
  const base = "cpf|cnpj";
  if (pattern && pattern.length <= 500) {
    try { return new RegExp(`${base}|${pattern}`, "i"); } catch { /* padrão inválido: usa o básico */ }
  }
  return new RegExp(base, "i");
}

export function cleanProperties(props: unknown, drop: RegExp): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!props || typeof props !== "object") return out;
  for (const [k, v] of Object.entries(props as Record<string, unknown>)) {
    if (drop.test(k)) continue;
    if (v !== null && typeof v === "object") continue; // atributos aninhados não interessam
    if (typeof v === "string" && v.length > 2000) { out[k] = v.slice(0, 2000); continue; }
    out[k] = v;
  }
  return out;
}

function pickCI(props: Record<string, unknown>, keys: string[]): unknown {
  const lower = new Map<string, unknown>();
  for (const [k, v] of Object.entries(props)) lower.set(k.toLowerCase(), v);
  for (const k of keys) {
    const v = lower.get(k);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return null;
}

export function pickMunicipality(props: Record<string, unknown>): string | null {
  const v = pickCI(props, [
    "municipio", "municipality", "nom_munici", "nm_mun", "nm_municip", "nome_munic", "nome_mun",
    "mun_nome", "municipali", "ing_nm_municipio", "nom_municipio", "county",
  ]);
  return v == null ? null : String(v).slice(0, 120);
}

export function pickUf(props: Record<string, unknown>): string | null {
  const v = pickCI(props, ["uf", "sg_uf", "sigla_uf", "uf_sigla", "estado", "state", "ing_sg_ufmunicipio"]);
  return normalizeUf(v);
}

export function pickAreaHa(props: Record<string, unknown>): number | null {
  const v = pickCI(props, ["area_ha", "num_area", "areaha", "area_hecta", "nu_area_ha", "qtd_area_ha"]);
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function kindGeometryType(kind: string | null | undefined): "polygon" | "point" {
  return kind === "outorga" ? "point" : "polygon";
}

export function kindCategory(kind: string | null | undefined): string {
  switch (kind) {
    case "sigef": case "snci": case "assentamento": case "quilombola": case "terra_indigena": return "fundiario";
    case "embargo": case "auto_infracao": return "fiscalizacao";
    case "credito_rural": return "outro";
    default: return "ambiental";
  }
}

/** Texto curto e sem marcação para mensagens de erro vindas do servidor remoto. */
export function shortText(s: string, max = 300): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
