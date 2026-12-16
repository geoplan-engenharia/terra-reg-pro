// Inteligência do imóvel: ficha (matrícula, confrontantes, restrições),
// busca unificada e monitoramento. Tudo passa por funções do banco, que
// checam login, organização e assinatura.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = supabase as any;

export type LayerKind =
  | "car" | "sigef" | "snci" | "embargo" | "auto_infracao" | "desmatamento" | "alerta_desmatamento"
  | "uc" | "terra_indigena" | "quilombola" | "assentamento" | "outorga" | "credito_rural"
  | "supressao" | "manejo" | "uso_solo" | "outros";

export type LayerGroup = "fundiario" | "car" | "ambiental" | "indigena" | "agua" | "credito" | "outros";

export const KIND_META: Record<LayerKind, { label: string; short: string; color: string }> = {
  sigef: { label: "SIGEF (INCRA)", short: "SIGEF", color: "#e11d48" },
  snci: { label: "SNCI (INCRA)", short: "SNCI", color: "#1e3a8a" },
  car: { label: "CAR (SICAR)", short: "CAR", color: "#22c55e" },
  embargo: { label: "Área embargada (IBAMA)", short: "Embargo", color: "#f97316" },
  auto_infracao: { label: "Auto de infração (IBAMA)", short: "Auto de infração", color: "#ea580c" },
  desmatamento: { label: "Desmatamento (PRODES)", short: "Desmatamento", color: "#b91c1c" },
  alerta_desmatamento: { label: "Alerta de desmatamento (DETER)", short: "Alerta DETER", color: "#dc2626" },
  uc: { label: "Unidade de conservação", short: "UC", color: "#16a34a" },
  terra_indigena: { label: "Terra indígena", short: "Terra indígena", color: "#a855f7" },
  quilombola: { label: "Território quilombola", short: "Quilombola", color: "#b45309" },
  assentamento: { label: "Assentamento (INCRA)", short: "Assentamento", color: "#ca8a04" },
  outorga: { label: "Outorga de água", short: "Outorga", color: "#0ea5e9" },
  credito_rural: { label: "Crédito rural (SICOR)", short: "Crédito rural", color: "#f59e0b" },
  supressao: { label: "Autorização de supressão", short: "Supressão", color: "#84cc16" },
  manejo: { label: "Manejo florestal", short: "Manejo", color: "#65a30d" },
  uso_solo: { label: "Uso do solo", short: "Uso do solo", color: "#a3a3a3" },
  outros: { label: "Outras camadas", short: "Outros", color: "#64748b" },
};

export const GROUP_META: Record<LayerGroup, { label: string; color: string; order: number }> = {
  fundiario: { label: "Fundiário", color: "#e11d48", order: 1 },
  car: { label: "CAR", color: "#22c55e", order: 2 },
  ambiental: { label: "Ambiental", color: "#f97316", order: 3 },
  indigena: { label: "Indígenas", color: "#a855f7", order: 4 },
  agua: { label: "Outorgas", color: "#0ea5e9", order: 5 },
  credito: { label: "Crédito rural", color: "#f59e0b", order: 6 },
  outros: { label: "Outras", color: "#64748b", order: 7 },
};

export function kindMeta(kind: string | null | undefined) {
  return KIND_META[(kind as LayerKind) ?? "outros"] ?? KIND_META.outros;
}

export type Confianca = "alta" | "media" | "baixa";

export interface MatriculaCandidate {
  matricula: string;
  confianca: Confianca;
  fonte: string;
  feature_id: string | null;
  ccir: string | null;
  certificacao: string | null;
  denominacao: string | null;
  sobreposicao_pct: number | null;
}

export interface IntelParcel {
  feature_id: string;
  kind?: string;
  base?: string;
  layer: string;
  external_id: string | null;
  matriculas: string[] | null;
  ccir?: string | null;
  certificacao?: string | null;
  denominacao: string | null;
  status: string | null;
  area_ha: number | null;
  inter_ha?: number;
  pct_imovel?: number;
  pct_parcela?: number;
  pct_car?: number;
  lado?: string | null;
  dist_m?: number;
}

export interface IntelRestriction {
  feature_id: string;
  kind: LayerKind;
  layer: string;
  color: string;
  external_id: string | null;
  denominacao: string | null;
  status: string | null;
  inter_ha: number;
  pct_imovel: number;
  properties: Record<string, unknown>;
}

export interface IntelGeneric {
  feature_id: string;
  layer: string;
  external_id: string | null;
  denominacao?: string | null;
  status?: string | null;
  inter_ha?: number;
  area_ha?: number;
  pct_imovel?: number;
  dist_m?: number;
  dentro?: boolean;
  properties: Record<string, unknown>;
}

export interface PropertyIntel {
  error?: string;
  area_ha: number;
  centroide: [number, number];
  bbox: [number, number, number, number];
  imovel: (IntelParcel & { municipio?: string; uf?: string; properties?: Record<string, unknown> }) | null;
  matriculas: MatriculaCandidate[];
  fundiario: IntelParcel[];
  car: IntelParcel[];
  restricoes: IntelRestriction[];
  credito_rural: IntelGeneric[];
  outorgas: IntelGeneric[];
  confrontantes: IntelParcel[];
  resumo: {
    matriculas: number; restricoes: number; embargos: number; desmatamento: number;
    areas_protegidas: number; credito_rural: number; outorgas: number; confrontantes: number;
  };
  gerado_em: string;
}

export interface FeatureDetails {
  id: string;
  layer_id: string;
  data_source_key: string;
  layer_name: string;
  kind: LayerKind;
  group_key: LayerGroup;
  color: string;
  external_id: string | null;
  municipality: string | null;
  uf: string | null;
  area_ha: number | null;
  properties_json: Record<string, unknown>;
  matriculas: string[] | null;
  ccir: string | null;
  certificacao: string | null;
  denominacao: string | null;
  status_label: string | null;
  source_updated_at: string | null;
  created_at: string;
  geometry_geojson: GeoJSON.Geometry | null;
  bbox: [number, number, number, number] | null;
}

export interface SearchHit {
  feature_id: string;
  layer_id: string;
  layer_name: string;
  kind: LayerKind;
  match_type: "car" | "certificacao" | "ccir" | "matricula" | "nome";
  external_id: string | null;
  matriculas: string[] | null;
  ccir: string | null;
  certificacao: string | null;
  denominacao: string | null;
  status_label: string | null;
  municipality: string | null;
  uf: string | null;
  area_ha: number | null;
  bbox: [number, number, number, number] | null;
}

function friendly(e: unknown): Error {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/assinatura inativa|teste encerrado/i.test(msg)) {
    return new Error("Seu período de teste terminou. Assine um plano para consultar imóveis.");
  }
  return new Error(msg);
}

export async function fetchFeatureDetails(featureId: string): Promise<FeatureDetails | null> {
  const { data, error } = await sb.rpc("get_feature_details", { _feature_id: featureId });
  if (error) throw friendly(error);
  return (data ?? null) as FeatureDetails | null;
}

export function useFeatureDetails(featureId: string | null) {
  return useQuery({
    queryKey: ["feature_details", featureId],
    enabled: !!featureId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchFeatureDetails(featureId!),
  });
}

export type IntelTarget = { featureId: string } | { propertyId: string } | { geojson: GeoJSON.Geometry };

function targetKey(t: IntelTarget | null) {
  if (!t) return null;
  if ("featureId" in t) return `f:${t.featureId}`;
  if ("propertyId" in t) return `p:${t.propertyId}`;
  return `g:${JSON.stringify(t.geojson).length}:${JSON.stringify(t.geojson).slice(0, 120)}`;
}

export async function fetchPropertyIntel(t: IntelTarget): Promise<PropertyIntel> {
  const args =
    "featureId" in t ? { _feature_id: t.featureId }
    : "propertyId" in t ? { _property_id: t.propertyId }
    : { _geojson: t.geojson };
  const { data, error } = await sb.rpc("property_intel", args);
  if (error) throw friendly(error);
  const r = data as PropertyIntel;
  if (r?.error) throw new Error(r.error);
  return r;
}

export function usePropertyIntel(target: IntelTarget | null) {
  return useQuery({
    queryKey: ["property_intel", targetKey(target)],
    enabled: !!target,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: () => fetchPropertyIntel(target!),
  });
}

export function useSearchProperties() {
  return useMutation({
    mutationFn: async (input: { q: string; uf?: string; municipio?: string; limit?: number }): Promise<SearchHit[]> => {
      const { data, error } = await sb.rpc("search_properties", {
        _q: input.q, _uf: input.uf || null, _municipio: input.municipio || null, _limit: input.limit ?? 30,
      });
      if (error) throw friendly(error);
      return (data ?? []) as SearchHit[];
    },
  });
}

export interface MonitorState {
  property_id: string;
  last_run_at: string;
  car_status: string | null;
  summary: PropertyIntel["resumo"] | null;
  intel: PropertyIntel | null;
}

export function useMonitorState(propertyId: string | null) {
  return useQuery({
    queryKey: ["monitor_state", propertyId],
    enabled: !!propertyId,
    queryFn: async (): Promise<MonitorState | null> => {
      const { data, error } = await sb.from("property_monitor_state").select("*").eq("property_id", propertyId).maybeSingle();
      if (error) throw error;
      return (data ?? null) as MonitorState | null;
    },
  });
}

export function useMonitorStates() {
  return useQuery({
    queryKey: ["monitor_states"],
    queryFn: async (): Promise<MonitorState[]> => {
      const { data, error } = await sb.from("property_monitor_state")
        .select("property_id,last_run_at,car_status,summary");
      if (error) throw error;
      return (data ?? []) as MonitorState[];
    },
  });
}

function invalidateMonitoring(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["monitor_state"] });
  qc.invalidateQueries({ queryKey: ["monitor_states"] });
  qc.invalidateQueries({ queryKey: ["monitoring_alerts"] });
  qc.invalidateQueries({ queryKey: ["unified_alerts"] });
  qc.invalidateQueries({ queryKey: ["properties"] });
  qc.invalidateQueries({ queryKey: ["property"] });
}

export function useRefreshPropertyIntel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (propertyId: string): Promise<PropertyIntel> => {
      const { data, error } = await sb.rpc("refresh_property_intel", { _property_id: propertyId });
      if (error) throw friendly(error);
      return data as PropertyIntel;
    },
    onSuccess: () => invalidateMonitoring(qc),
  });
}

export function useRunPropertyMonitoring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (propertyId: string): Promise<number> => {
      const { data, error } = await sb.rpc("run_property_monitoring", { _property_id: propertyId });
      if (error) throw friendly(error);
      return Number(data ?? 0);
    },
    onSuccess: () => invalidateMonitoring(qc),
  });
}

export function useRunOrgMonitoring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<{ imoveis: number; novos_alertas: number }> => {
      const { data, error } = await sb.rpc("run_org_monitoring");
      if (error) throw friendly(error);
      return data as { imoveis: number; novos_alertas: number };
    },
    onSuccess: () => invalidateMonitoring(qc),
  });
}

// ---------- utilitários de apresentação ----------
export const fmtHa = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(Number(v)) ? "—"
  : `${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ha`;

export const fmtMatricula = (m: string) => {
  const n = String(m).replace(/\D/g, "");
  return n ? Number(n).toLocaleString("pt-BR") : m;
};

export const fmtCcir = (c: string | null | undefined) => {
  const d = (c ?? "").replace(/\D/g, "");
  return d.length === 13 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}.${d.slice(9, 12)}-${d.slice(12)}` : (c ?? "—");
};

export const CONFIANCA_META: Record<Confianca, { label: string; cls: string; hint: string }> = {
  alta: { label: "Confiança alta", cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
    hint: "Parcela certificada no SIGEF que coincide com o imóvel." },
  media: { label: "Confiança média", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
    hint: "Declarada no CAR ou parcela SIGEF que cobre boa parte do imóvel. Confira com a certidão." },
  baixa: { label: "Confiança baixa", cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30",
    hint: "Sobreposição parcial. Use apenas como pista." },
};

export function geometryToKml(geom: GeoJSON.Geometry, name: string, props: Record<string, unknown> = {}): string {
  const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
  const ring = (r: number[][]) => `<LinearRing><coordinates>${r.map((p) => `${p[0]},${p[1]},0`).join(" ")}</coordinates></LinearRing>`;
  const poly = (p: number[][][]) =>
    `<Polygon><outerBoundaryIs>${ring(p[0])}</outerBoundaryIs>${p.slice(1).map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join("")}</Polygon>`;
  let body = "";
  if (geom.type === "Polygon") body = poly(geom.coordinates as number[][][]);
  else if (geom.type === "MultiPolygon") body = `<MultiGeometry>${(geom.coordinates as number[][][][]).map(poly).join("")}</MultiGeometry>`;
  else if (geom.type === "Point") body = `<Point><coordinates>${(geom.coordinates as number[]).join(",")},0</coordinates></Point>`;
  const data = Object.entries(props)
    .filter(([, v]) => v != null && typeof v !== "object")
    .map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(String(v))}</value></Data>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name>` +
    `<Style id="p"><LineStyle><color>ff00ffff</color><width>2</width></LineStyle><PolyStyle><color>3300ffff</color></PolyStyle></Style>` +
    `<Placemark><name>${esc(name)}</name><styleUrl>#p</styleUrl><ExtendedData>${data}</ExtendedData>${body}</Placemark></Document></kml>`;
}

export function downloadText(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- coordenadas (status do mapa) ----------
export function toDMS(v: number, pos: string, neg: string) {
  const s = v >= 0 ? pos : neg;
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const sec = ((a - d) * 60 - m) * 60;
  return `${d}°${String(m).padStart(2, "0")}'${sec.toFixed(2).padStart(5, "0")}"${s}`;
}

// UTM SIRGAS 2000 (elipsoide GRS80), fuso automático.
export function toUTM(lat: number, lng: number) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const zone = Math.floor((lng + 180) / 6) + 1;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * Math.PI / 180;
  const phi = lat * Math.PI / 180, lam = lng * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lon0);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const E = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  let Nn = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24
    + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720));
  if (lat < 0) Nn += 10000000;
  return { zone, hemi: lat < 0 ? "S" : "N", E, N: Nn };
}
