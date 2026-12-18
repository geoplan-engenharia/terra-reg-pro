import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MLMap, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 procura o worker em "./maplibre-gl-worker.mjs" ao lado do bundle, arquivo que o
// Vite não emite, e esse worker ainda importa "./maplibre-gl-shared.mjs". "?worker&url" faz o
// Vite empacotar o worker com tudo o que ele importa num arquivo só. Sem isso nenhuma camada
// vetorial (CAR, SIGEF...) é desenhada.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
if (typeof window !== "undefined") maplibregl.setWorkerUrl(maplibreWorkerUrl);
import { useProperties } from "@/lib/queries";
import type { RuralProperty } from "@/lib/types";
import { ImovelPanel } from "./ImovelPanel";
import { PropertyForm } from "./PropertyForm";
import { FichaImovel, type FichaPreview } from "./FichaImovel";
import { FichaOutorga } from "./FichaOutorga";
import { FichaCredito } from "./FichaCredito";
import { BuscaImovel } from "./BuscaImovel";
import { MapStatusBar } from "./MapStatusBar";
import { LayerControl } from "./LayerControl";
import { PlaceSearch } from "./PlaceSearch";
import { MapLegend } from "./MapLegend";
import { useAuth } from "@/lib/auth";
import { ChevronRight, ChevronDown, Search, Loader2, Plus, Layers as LayersIcon, Briefcase } from "lucide-react";
import { cn } from "@/lib/utils";
import { useGuardTrial } from "./TrialGuard";
import { useDataLayers, type DataLayer } from "@/lib/layer-queries";
import { fetchFeatureDetails, type SearchHit } from "@/lib/intel";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { MapTools, type ToolMode } from "./MapTools";

const LAYER_PREFS_KEY = "geoterra:active-layers";
/** Nível a partir do qual as camadas aparecem como polígonos (abaixo, pontos agregados). */
const POLY_MIN_ZOOM = 11;
const BASEMAP_PREFS_KEY = "geoterra:basemap";

type BasemapId = "satellite" | "hybrid" | "streets" | "topo";

const ESRI_IMG = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const BASEMAPS: Record<BasemapId, { label: string; tiles: string[]; attribution: string; labels?: string }> = {
  satellite: { label: "Satélite", tiles: [ESRI_IMG], attribution: "Imagery © Esri, Maxar, Earthstar Geographics" },
  hybrid: {
    label: "Satélite + rótulos",
    tiles: [ESRI_IMG],
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    labels: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
  },
  streets: {
    label: "Ruas (OSM)",
    tiles: ["https://a.tile.openstreetmap.org/{z}/{x}/{y}.png", "https://b.tile.openstreetmap.org/{z}/{x}/{y}.png"],
    attribution: "© OpenStreetMap contributors",
  },
  topo: {
    label: "Topográfico",
    tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"],
    attribution: "Topo © Esri",
  },
};

function colorForProperty(p: RuralProperty): string {
  if (p.car_status === "cancelado" || p.car_status === "suspenso") return "#e85d4a";
  if (p.car_status === "nao_cadastrado" || p.sigef_status !== "certificado") return "#f4a02b";
  return "#5fbb6f";
}

function geomBounds(geom: GeoJSON.Geometry): [[number, number], [number, number]] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as number[];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  walk((geom as any).coordinates);
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

function buildStyle(id: BasemapId): StyleSpecification {
  const b = BASEMAPS[id];
  const style: StyleSpecification = {
    version: 8,
    sources: { base: { type: "raster", tiles: b.tiles, tileSize: 256, attribution: b.attribution, maxzoom: 19 } },
    layers: [{ id: "base", type: "raster", source: "base" }],
  };
  if (b.labels) {
    style.sources.labels = { type: "raster", tiles: [b.labels], tileSize: 256, maxzoom: 19 };
    style.layers.push({ id: "labels", type: "raster", source: "labels" });
  }
  return style;
}

// `v` muda quando a camada é reimportada, invalidando caches de navegador e borda.
const layerVersion = (l: DataLayer) => {
  const t = Date.parse(l.last_sync_at ?? l.updated_at ?? "");
  return Number.isFinite(t) ? Math.floor(t / 1000).toString(36) : "0";
};
const tileUrl = (l: DataLayer) =>
  `${window.location.origin}/api/public/vector-tile?z={z}&x={x}&y={y}&layer_id=${l.id}&v=${layerVersion(l)}`;

type FichaState = { featureId?: string; propertyId?: string; preview: FichaPreview };

export function MapaInterativo() {
  const { canEditProperties } = useAuth();
  const guardTrial = useGuardTrial();
  const { data: properties = [], isLoading } = useProperties();
  const { data: dataLayers = [] } = useDataLayers();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeLayerIds, setActiveLayerIds] = useState<Record<string, boolean>>({});
  const [busca, setBusca] = useState("");
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [editTarget, setEditTarget] = useState<RuralProperty | null>(null);
  const [ficha, setFicha] = useState<FichaState | null>(null);
  const [highlightIds, setHighlightIds] = useState<string[]>([]);
  const [carteiraOpen, setCarteiraOpen] = useState(false);
  const coordMarker = useRef<maplibregl.Marker | null>(null);
  const [initialQ, setInitialQ] = useState<string | undefined>(undefined);
  const clickSeq = useRef(0);
  const hoverHandlers = useRef<{ setPointer: () => void; clearPointer: () => void } | null>(null);
  const hoverBound = useRef<Set<string>>(new Set());
  const [basemap, setBasemap] = useState<BasemapId>("hybrid");
  const [zoomLevel, setZoomLevel] = useState(4);
  const [styleVersion, setStyleVersion] = useState(0);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const styleReady = useRef(false);
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [mapObj, setMapObj] = useState<MLMap | null>(null);
  const toolModeRef = useRef<ToolMode>("none");
  const handleToolMode = useCallback((m: ToolMode) => { toolModeRef.current = m; }, []);

  // Busca vinda do cabeçalho (/mapa?q=...)
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("q");
      if (q) setInitialQ(q);
    } catch { /* ignore */ }
  }, []);

  // Load prefs after hydration
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LAYER_PREFS_KEY);
      if (raw) setActiveLayerIds(JSON.parse(raw));
      const bm = window.localStorage.getItem(BASEMAP_PREFS_KEY) as BasemapId | null;
      if (bm && BASEMAPS[bm]) setBasemap(bm);
    } catch { /* ignore */ }
    setPrefsLoaded(true);
  }, []);
  useEffect(() => {
    if (!prefsLoaded) return;
    try {
      window.localStorage.setItem(LAYER_PREFS_KEY, JSON.stringify(activeLayerIds));
      window.localStorage.setItem(BASEMAP_PREFS_KEY, basemap);
    } catch { /* ignore */ }
  }, [activeLayerIds, basemap, prefsLoaded]);

  const selected = useMemo(() => properties.find((p) => p.id === selectedId) ?? null, [properties, selectedId]);
  const georef = useMemo(() => properties.filter((p) => p.centroid_lat != null && p.centroid_lng != null), [properties]);
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return georef;
    return georef.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.owner_name ?? "").toLowerCase().includes(q) ||
        (i.car_code ?? "").toLowerCase().includes(q) ||
        (i.matricula_number ?? "").toLowerCase().includes(q)
    );
  }, [busca, georef]);

  const visibleLayers = useMemo(() => dataLayers.filter((l) => l.visible_to_users && l.status === "ativa"), [dataLayers]);
  const activeLayersList = useMemo(() => visibleLayers.filter((l) => activeLayerIds[l.id]), [visibleLayers, activeLayerIds]);

  // Latest values for map event handlers
  const stateRef = useRef({ activeLayersList, properties });
  stateRef.current = { activeLayersList, properties };

  const flyTo = useCallback((lat: number, lng: number, zoom = 14) => {
    mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 1200 });
  }, []);
  const fitBounds = useCallback((b: [[number, number], [number, number]], maxZoom = 15) => {
    mapRef.current?.fitBounds(b, { padding: 60, maxZoom, duration: 1000 });
  }, []);

  // Token atual para os recortes (atualizado em cada renovação de sessão)
  const tileTokenRef = useRef<string | null>(null);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { tileTokenRef.current = data.session?.access_token ?? null; });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      tileTokenRef.current = session?.access_token ?? null;
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Init map once
  useEffect(() => {
    if (!hostRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: hostRef.current,
      style: buildStyle(basemap),
      center: [-51.9253, -14.235],
      zoom: 4,
      maxZoom: 21,
      attributionControl: { compact: true },
      canvasContextAttributes: { preserveDrawingBuffer: true },
      // Envia o token do usuário apenas nas URLs dos recortes da própria aplicação.
      transformRequest: (url) => {
        if (url.startsWith(`${window.location.origin}/api/public/vector-tile`) && tileTokenRef.current) {
          return { url, headers: { Authorization: `Bearer ${tileTokenRef.current}` } };
        }
        return { url };
      },
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "bottom-left");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("zoomend", () => setZoomLevel(map.getZoom()));
    // Falha ao baixar tiles das camadas: avisa uma vez por motivo (antes ficava mudo)
    const tileErrSeen = new Set<string>();
    map.on("error", (ev: { error?: { status?: number; message?: string; url?: string }; sourceId?: string }) => {
      const isTile = ev.sourceId?.startsWith("dl-src-") || ev.sourceId?.startsWith("dl-pts-src-") || (ev.error?.url ?? "").includes("/api/public/vector-tile");
      if (!isTile) return;
      const st = ev.error?.status ?? 0;
      const key = String(st || ev.error?.message || "erro");
      if (tileErrSeen.has(key)) return;
      tileErrSeen.add(key);
      console.warn("[mapa] tile", st, ev.error?.message);
      const msg = st === 401 ? "Sessão expirada ao carregar a camada. Saia e entre de novo."
        : st === 402 ? "Assinatura inativa: as camadas do mapa ficam disponíveis com um plano ativo."
        : st === 404 ? "Esta camada não está disponível para o seu perfil."
        : `Não foi possível carregar a camada${st ? ` (erro ${st})` : ""}.`;
      toast.error(msg);
    });
    map.on("style.load", () => { styleReady.current = true; setStyleVersion((v) => v + 1); });

    map.on("click", async (e: maplibregl.MapMouseEvent) => {
      if (toolModeRef.current !== "none") return;
      // Properties first
      const props = map.queryRenderedFeatures(e.point, { layers: map.getLayer("props-circle") ? ["props-circle"] : [] });
      if (props.length) {
        clickSeq.current++;
        setSelectedId(String(props[0].properties?.id));
        setFicha(null);
        return;
      }
      const fillIds = stateRef.current.activeLayersList.map((l) => `dl-fill-${l.id}`).filter((id) => map.getLayer(id));
      const ptIds = stateRef.current.activeLayersList.flatMap((l) => [`dl-pts-${l.id}`, `dl-ptf-${l.id}`]).filter((id) => map.getLayer(id));
      const hits = map.queryRenderedFeatures(e.point, { layers: [...fillIds, ...ptIds] });
      if (!hits.length) return;
      // Ponto (outorga) clicado em cima de um polígono (CAR, SIGEF): o ponto ganha.
      const hit = hits.find((h) => /^dl-ptf-/.test(String(h.layer.id))) ?? hits[0];
      const layerId = String(hit.layer.id).replace(/^dl-(fill|pts|ptf)-/, "");
      const layer = stateRef.current.activeLayersList.find((l) => l.id === layerId);
      const featId = hit.properties?.id as string | undefined;
      if (!featId || !layer) {
        map.easeTo({ center: e.lngLat, zoom: Math.max(map.getZoom() + 3, 10) });
        toast.info("Aproxime o mapa para clicar em um imóvel individual.");
        return;
      }
      // A ficha abre na hora com o que veio no tile; o resto chega das bases.
      const tp = hit.properties ?? {};
      clickSeq.current++;
      setHighlightIds([]);
      setSelectedId(null);
      setFicha({
        featureId: featId,
        preview: {
          title: (tp.nome as string) || null,
          code: (tp.cod_imovel as string) || null,
          municipio: (tp.municipio as string) || null,
          area_ha: typeof tp.area_ha === "number" ? tp.area_ha : null,
          kind: layer.kind ?? null,
          layerName: layer.name,
        },
      });
    });

    // Cursor "mãozinha" por camada (não varre o mapa a cada movimento do mouse)
    const setPointer = () => { if (toolModeRef.current === "none") map.getCanvas().style.cursor = "pointer"; };
    const clearPointer = () => { if (toolModeRef.current === "none") map.getCanvas().style.cursor = ""; };
    map.on("mouseenter", "props-circle", setPointer);
    map.on("mouseleave", "props-circle", clearPointer);
    hoverHandlers.current = { setPointer, clearPointer };

    mapRef.current = map;
    setMapObj(map);
    return () => { map.remove(); mapRef.current = null; setMapObj(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap change
  const firstBasemap = useRef(true);
  useEffect(() => {
    if (firstBasemap.current) { firstBasemap.current = false; return; }
    styleReady.current = false;
    mapRef.current?.setStyle(buildStyle(basemap));
  }, [basemap]);

  // Data layers (vector tiles)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady.current) return;
    const wanted = new Set(activeLayersList.map((l) => l.id));
    // remove stale
    for (const l of map.getStyle().layers ?? []) {
      const m = /^dl-(?:fill|line|sel|hl|pts|ptf)-(.+)$/.exec(l.id);
      if (m && !wanted.has(m[1])) map.removeLayer(l.id);
    }
    for (const id of Object.keys(map.getStyle().sources ?? {})) {
      const m = /^dl-(?:pts-)?src-(.+)$/.exec(id);
      if (m && !wanted.has(m[1])) map.removeSource(id);
    }
    const before = map.getLayer("props-circle") ? "props-circle" : undefined;
    for (const l of activeLayersList) {
      const src = `dl-src-${l.id}`;
      if (!map.getSource(src)) {
        // Duas fontes por camada: pontos agregados nos níveis 2–7 (ampliados até o 11) e
        // polígonos nos níveis 11–12. Os níveis 8–10 nunca são pedidos: num estado como o PR
        // (550 mil imóveis) cada tile desses passa de 0,7 MB e leva 7 a 20 s para gerar.
        // Acima do 12 o MapLibre amplia o tile do 12, que já traz a geometria completa.
        const ptsSrc = `dl-pts-src-${l.id}`;
        // Camadas de pontos (outorgas, poços): bolinhas maiores e com contorno, senão somem no satélite.
        const isPoint = l.geometry_type === "point";
        if (!map.getSource(ptsSrc)) map.addSource(ptsSrc, { type: "vector", tiles: [tileUrl(l)], minzoom: 2, maxzoom: 7 });
        map.addSource(src, { type: "vector", tiles: [tileUrl(l)], minzoom: POLY_MIN_ZOOM, maxzoom: 12 });
        map.addLayer({
          id: `dl-pts-${l.id}`, type: "circle", source: ptsSrc, "source-layer": "points", maxzoom: POLY_MIN_ZOOM,
          paint: {
            "circle-color": l.color,
            "circle-opacity": isPoint ? 0.9 : 0.75,
            "circle-radius": isPoint
              ? ["interpolate", ["linear"], ["zoom"], 4, 2, 8, 3.5, 11, 5]
              : ["interpolate", ["linear"], ["zoom"], 4, 1, 8, 2.5, 11, 4],
            ...(isPoint ? { "circle-stroke-color": "#ffffff", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 0.3, 11, 1] } : {}),
          },
        }, before);
        // Do nível 11 em diante a fonte "features" traz a geometria real: pontos precisam de
        // uma camada de círculo própria (fill/line não desenham ponto).
        map.addLayer({
          id: `dl-ptf-${l.id}`, type: "circle", source: src, "source-layer": "features", minzoom: POLY_MIN_ZOOM,
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-color": l.color,
            "circle-opacity": 0.9,
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 5, 16, 8],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.2,
          },
        }, before);
        map.addLayer({
          id: `dl-fill-${l.id}`, type: "fill", source: src, "source-layer": "features", minzoom: POLY_MIN_ZOOM,
          paint: { "fill-color": l.color, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.28, 14, 0.18] },
        }, before);
        map.addLayer({
          id: `dl-line-${l.id}`, type: "line", source: src, "source-layer": "features", minzoom: POLY_MIN_ZOOM,
          paint: { "line-color": l.color, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 13, 1, 17, 1.8] },
        }, before);
        map.addLayer({
          id: `dl-hl-${l.id}`, type: "line", source: src, "source-layer": "features", minzoom: POLY_MIN_ZOOM,
          filter: ["in", ["get", "id"], ["literal", [""]]],
          paint: { "line-color": "#facc15", "line-width": 2.5, "line-dasharray": [2, 1] },
        }, before);
        map.addLayer({
          id: `dl-sel-${l.id}`, type: "line", source: src, "source-layer": "features", minzoom: POLY_MIN_ZOOM,
          filter: ["==", ["get", "id"], ""],
          paint: { "line-color": "#ffffff", "line-width": 3 },
        }, before);
      }
      // Listeners de camada ficam no mapa mesmo após troca de estilo: registra uma vez só.
      const h = hoverHandlers.current;
      if (h) {
        for (const lid of [`dl-fill-${l.id}`, `dl-pts-${l.id}`, `dl-ptf-${l.id}`]) {
          if (hoverBound.current.has(lid)) continue;
          map.on("mouseenter", lid, h.setPointer);
          map.on("mouseleave", lid, h.clearPointer);
          hoverBound.current.add(lid);
        }
      }
    }
  }, [activeLayersList, styleVersion]);

  // Destaque: feição da ficha (branco) e confrontantes (amarelo tracejado)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady.current) return;
    const sel = ficha?.featureId ?? "";
    const hl = highlightIds.length ? highlightIds : [""];
    for (const l of activeLayersList) {
      if (map.getLayer(`dl-sel-${l.id}`)) map.setFilter(`dl-sel-${l.id}`, ["==", ["get", "id"], sel]);
      if (map.getLayer(`dl-hl-${l.id}`)) map.setFilter(`dl-hl-${l.id}`, ["in", ["get", "id"], ["literal", hl]]);
    }
  }, [ficha, highlightIds, activeLayersList, styleVersion]);

  // Properties (GeoJSON points)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady.current) return;
    const fc: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: filtrados.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [Number(p.centroid_lng), Number(p.centroid_lat)] },
        properties: { id: p.id, color: colorForProperty(p), active: p.id === selectedId ? 1 : 0, name: p.name },
      })),
    };
    const src = map.getSource("props") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(fc);
    else {
      map.addSource("props", { type: "geojson", data: fc });
      map.addLayer({
        id: "props-circle", type: "circle", source: "props",
        paint: {
          "circle-color": ["get", "color"],
          "circle-opacity": ["case", ["==", ["get", "active"], 1], 0.9, 0.6],
          "circle-radius": ["case", ["==", ["get", "active"], 1], 11, 7],
          "circle-stroke-color": ["case", ["==", ["get", "active"], 1], "#ffffff", ["get", "color"]],
          "circle-stroke-width": 2,
        },
      });
    }
  }, [filtrados, selectedId, styleVersion]);

  const toggleLayer = (id: string) => setActiveLayerIds((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleMany = (ids: string[], on: boolean) =>
    setActiveLayerIds((prev) => { const n = { ...prev }; ids.forEach((i) => { n[i] = on; }); return n; });

  // Garante que a camada de uma feição esteja ligada e enquadra a feição
  const openFeature = useCallback((featureId: string, layerId: string | null, bbox: [number, number, number, number] | null, preview: FichaPreview) => {
    if (layerId) setActiveLayerIds((prev) => ({ ...prev, [layerId]: true }));
    if (bbox) fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], 16);
    clickSeq.current++;
    setSelectedId(null);
    setHighlightIds([]);
    setFicha({ featureId, preview });
  }, [fitBounds]);

  const onSearchHit = useCallback((h: SearchHit) => {
    openFeature(h.feature_id, h.layer_id, h.bbox, {
      title: h.denominacao, code: h.external_id, municipio: `${h.municipality ?? "—"}/${h.uf ?? "—"}`,
      area_ha: h.area_ha, kind: h.kind, layerName: h.layer_name,
    });
  }, [openFeature]);

  const onFocusFeature = useCallback(async (featureId: string, preview: FichaPreview) => {
    try {
      const d = await fetchFeatureDetails(featureId);
      openFeature(featureId, d?.layer_id ?? null, d?.bbox ?? null, { ...preview, kind: d?.kind ?? preview.kind, layerName: d?.layer_name });
    } catch (e) { toast.error((e as Error).message); }
  }, [openFeature]);
  const activateAll = () => {
    const next: Record<string, boolean> = {};
    visibleLayers.forEach((l) => { next[l.id] = true; });
    setActiveLayerIds(next);
  };
  const clearAll = () => setActiveLayerIds({});
  const resetLayers = () => {
    try { window.localStorage.removeItem(LAYER_PREFS_KEY); } catch { /* ignore */ }
    setActiveLayerIds({});
  };

  const zoomToLayer = useCallback((layer: DataLayer) => {
    setActiveLayerIds((prev) => ({ ...prev, [layer.id]: true }));
    const e = layer.extent;
    if (e && e.length === 4) fitBounds([[e[0], e[1]], [e[2], e[3]]], 12);
  }, [fitBounds]);

  // Diagnóstico de tiles: só com ?debug=tiles na URL (não aparece para usuários)
  const [tileDebug, setTileDebug] = useState<string[] | null>(null);
  useEffect(() => {
    const map = mapObj;
    if (!map || typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("debug") !== "tiles") return;
    const lines: string[] = [];
    const push = (t: string) => { lines.push(`${new Date().toISOString().slice(11, 19)} ${t}`); setTileDebug([...lines.slice(-25)]); };
    push(`worker=${(maplibregl.getWorkerUrl?.() ?? "?").slice(0, 40)} token=${tileTokenRef.current ? "sim" : "nao"} zoom=${map.getZoom().toFixed(1)}`);
    let loaded = 0;
    const onData = (e: { sourceId?: string; tile?: unknown; isSourceLoaded?: boolean }) => {
      if (e.sourceId?.startsWith("dl-src-") && e.tile) { loaded++; if (loaded <= 3 || loaded % 20 === 0) push(`tile ok #${loaded} ${e.sourceId.slice(7, 15)}`); }
    };
    const onErr = (e: { error?: { message?: string; status?: number; url?: string }; sourceId?: string }) =>
      push(`ERRO src=${e.sourceId ?? "-"} st=${e.error?.status ?? "-"} ${String(e.error?.message ?? "").slice(0, 160)}`);
    map.on("sourcedata", onData);
    map.on("error", onErr);
    const t = setTimeout(async () => {
      const srcs = Object.keys(map.getStyle()?.sources ?? {}).filter((k) => k.startsWith("dl-src-"));
      push(`fontes=${srcs.join(",") || "nenhuma"} camadas=${(map.getStyle()?.layers ?? []).filter((l) => l.id.startsWith("dl-")).length}`);
      for (const k of srcs.slice(0, 1)) {
        const src = map.getSource(k) as unknown as { tiles?: string[] } | undefined;
        const tpl = src?.tiles?.[0];
        if (!tpl) continue;
        const c = map.getCenter(); const z = Math.min(13, Math.max(8, Math.round(map.getZoom())));
        const n = 2 ** z; const x = Math.floor(((c.lng + 180) / 360) * n);
        const lat = (c.lat * Math.PI) / 180; const y = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n);
        const url = tpl.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
        try {
          const r = await fetch(url, { headers: tileTokenRef.current ? { Authorization: `Bearer ${tileTokenRef.current}` } : {} });
          const b = await r.arrayBuffer();
          push(`fetch direto z${z}/${x}/${y}: ${r.status} ${b.byteLength}B cache=${r.headers.get("x-tile-cache") ?? "-"} motivo=${r.headers.get("x-tile-reason") ?? "-"}`);
        } catch (err) { push(`fetch direto falhou: ${String(err).slice(0, 120)}`); }
      }
    }, 4000);
    return () => { clearTimeout(t); map.off("sourcedata", onData); map.off("error", onErr); };
  }, [mapObj, styleVersion]);

  return (
    <div ref={outerRef} className="geoterra-map-host relative h-full w-full">
      <div ref={hostRef} className="h-full w-full" />
      {tileDebug && (
        <pre data-testid="tile-debug" className="absolute bottom-16 right-2 z-50 max-h-72 max-w-md overflow-auto whitespace-pre-wrap rounded bg-black/80 p-2 text-[10px] text-green-300">
          {tileDebug.join("\n")}
        </pre>
      )}
      <MapTools
        map={mapObj}
        styleVersion={styleVersion}
        mapContainerRef={outerRef}
        onModeChange={handleToolMode}
        onFlyTo={(lat, lon, zoom) => flyTo(lat, lon, zoom ?? 15)}
        onFlyBounds={(b) => fitBounds(b, 16)}
      />

      <div className="absolute top-4 left-4 w-[21rem] max-w-[calc(100%-2rem)] max-h-[calc(100%-3.5rem)] flex flex-col gap-3 z-[999] overflow-y-auto pb-1">
        {/* relative z-20: as listas de sugestões (município, endereço) precisam ficar por cima dos cards de baixo */}
        <div className="relative z-20 shrink-0 rounded-lg border border-border bg-card/95 backdrop-blur shadow-panel p-3 space-y-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Consultar imóvel</div>
          <BuscaImovel
            onSelect={onSearchHit}
            initialQuery={initialQ}
            onCoordinate={(lat, lng) => {
              flyTo(lat, lng, 15);
              const map = mapRef.current;
              if (!map) return;
              coordMarker.current?.remove();
              coordMarker.current = new maplibregl.Marker({ color: "#facc15" }).setLngLat([lng, lat]).addTo(map);
              toast.info("Ligue as camadas SIGEF e CAR e clique no polígono para abrir a ficha.");
            }}
          />
          <PlaceSearch
            onSelect={(place) => {
              const isState = place.type === "state" || place.type === "administrative";
              if (isState && place.bbox) {
                const [s, n, w, e] = place.bbox;
                fitBounds([[w, s], [e, n]], 10);
              } else flyTo(place.lat, place.lon, 14);
            }}
          />
        </div>

        <LayerControl
          layers={visibleLayers}
          activeIds={activeLayerIds}
          onToggle={toggleLayer}
          onToggleMany={toggleMany}
          onZoom={zoomToLayer}
          onActivateAll={activateAll}
          onClearAll={clearAll}
          onReset={resetLayers}
        />

        <div className="rounded-lg border border-border bg-card/95 backdrop-blur shadow-panel overflow-hidden flex flex-col min-h-0 shrink-0">
          <button type="button" onClick={() => setCarteiraOpen((v) => !v)} aria-expanded={carteiraOpen}
            className="px-3 py-2.5 flex items-center justify-between hover:bg-accent/5">
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Briefcase className="h-3.5 w-3.5 text-primary" /> Minha carteira
              <span className="text-[10px] font-normal text-muted-foreground normal-case tracking-normal">{properties.length} imóve{properties.length === 1 ? "l" : "is"}</span>
            </span>
            <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition", carteiraOpen ? "" : "-rotate-90")} />
          </button>
          {carteiraOpen && (
            <>
              <div className="px-3 pb-2 space-y-2 border-t border-border pt-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Filtrar por nome, CAR ou matrícula"
                    aria-label="Filtrar imóveis da carteira"
                    className="h-8 w-full rounded-md border border-input bg-input/40 pl-8 pr-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                {canEditProperties && (
                  <button
                    type="button"
                    onClick={() => { if (guardTrial()) return; setEditTarget(null); setFormMode("create"); }}
                    className="w-full inline-flex items-center justify-center gap-2 h-8 rounded-md border border-border text-xs font-medium hover:bg-accent/10 transition"
                  >
                    <Plus className="h-3.5 w-3.5" /> Cadastrar imóvel manualmente
                  </button>
                )}
              </div>
              <div className="overflow-auto max-h-64 border-t border-border">
                {isLoading ? (
                  <div className="p-4 flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando imóveis...
                  </div>
                ) : properties.length === 0 ? (
                  <div className="p-4 text-xs text-muted-foreground">Nenhum imóvel na carteira. Consulte um imóvel e use "Salvar na carteira".</div>
                ) : georef.length === 0 ? (
                  <div className="p-4 text-xs text-muted-foreground">Nenhum imóvel possui coordenadas geográficas registradas.</div>
                ) : (
                  filtrados.map((p) => {
                    const active = p.id === selectedId;
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          setSelectedId(p.id);
                          setFicha(null);
                          flyTo(Number(p.centroid_lat), Number(p.centroid_lng));
                        }}
                        className={cn(
                          "w-full text-left px-3 py-2.5 border-b border-border last:border-b-0 hover:bg-accent/10 flex items-start gap-2.5 transition",
                          active && "bg-accent/10"
                        )}
                      >
                        <span className="mt-1 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: colorForProperty(p) }} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium truncate">{p.name}</div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {p.municipio ?? "—"}/{p.uf ?? "—"}
                            {p.area_ha != null ? ` · ${Number(p.area_ha).toLocaleString("pt-BR")} ha` : ""}
                            {p.matricula_number ? ` · Mat. ${p.matricula_number}` : ""}
                          </div>
                        </div>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground mt-1 shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <MapLegend activeLayers={activeLayersList} zoom={zoomLevel} />

      {/* Telas menores: seletor compacto para não cobrir a busca */}
      <label className="xl:hidden absolute top-4 right-4 z-[999] rounded-lg border border-border bg-card/95 backdrop-blur shadow-panel px-2 h-9 flex items-center gap-1.5">
        <LayersIcon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="sr-only">Mapa base</span>
        <select value={basemap} onChange={(e) => setBasemap(e.target.value as BasemapId)}
          className="bg-transparent text-xs font-medium focus:outline-none">
          {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => <option key={id} value={id}>{BASEMAPS[id].label}</option>)}
        </select>
      </label>
      <div className="hidden xl:flex absolute top-4 right-4 z-[999] rounded-lg border border-border bg-card/95 backdrop-blur shadow-panel p-2 items-center gap-1">
        <LayersIcon className="h-3.5 w-3.5 text-muted-foreground ml-1 mr-1" />
        {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setBasemap(id)}
            className={cn(
              "px-2.5 py-1 text-xs rounded-md transition",
              basemap === id ? "bg-primary text-primary-foreground font-medium" : "text-muted-foreground hover:bg-accent/10"
            )}
          >
            {BASEMAPS[id].label}
          </button>
        ))}
      </div>

      <MapStatusBar map={mapObj} />

      {selectedId && !ficha && (
        <ImovelPanel
          propertyId={selectedId}
          onClose={() => setSelectedId(null)}
          onEdit={() => { if (selected) { setEditTarget(selected); setFormMode("edit"); } }}
          onOpenFicha={() => {
            if (!selected) return;
            setFicha({ propertyId: selected.id, preview: { title: selected.name, code: selected.car_code, municipio: `${selected.municipio ?? "—"}/${selected.uf ?? "—"}`, area_ha: selected.area_ha, kind: "car" } });
          }}
        />
      )}

      {ficha?.featureId && ficha.preview.kind === "outorga" && (
        <FichaOutorga
          key={ficha.featureId}
          featureId={ficha.featureId}
          preview={ficha.preview}
          onClose={() => { clickSeq.current++; setFicha(null); setHighlightIds([]); }}
        />
      )}
      {ficha?.featureId && ficha.preview.kind === "credito_rural" && (
        <FichaCredito
          key={ficha.featureId}
          featureId={ficha.featureId}
          preview={ficha.preview}
          onClose={() => { clickSeq.current++; setFicha(null); setHighlightIds([]); }}
        />
      )}
      {ficha && !(ficha.featureId && (ficha.preview.kind === "outorga" || ficha.preview.kind === "credito_rural")) && (
        <FichaImovel
          key={ficha.featureId ?? ficha.propertyId}
          featureId={ficha.featureId}
          propertyId={ficha.propertyId}
          preview={ficha.preview}
          onClose={() => { clickSeq.current++; setFicha(null); setHighlightIds([]); }}
          onHighlight={setHighlightIds}
          onFocusFeature={onFocusFeature}
          onImported={(id) => {
            setFicha(null);
            setHighlightIds([]);
            setSelectedId(id);
            const p = properties.find((x) => x.id === id);
            if (p?.centroid_lat != null && p?.centroid_lng != null) flyTo(Number(p.centroid_lat), Number(p.centroid_lng));
          }}
        />
      )}

      {formMode && (
        <PropertyForm
          mode={formMode}
          property={editTarget}
          onClose={() => { setFormMode(null); setEditTarget(null); }}
          onSaved={(id) => {
            setSelectedId(id);
            const p = properties.find((x) => x.id === id);
            if (p?.centroid_lat != null && p?.centroid_lng != null) flyTo(Number(p.centroid_lat), Number(p.centroid_lng));
          }}
        />
      )}
    </div>
  );
}
