// Ficha de uma gleba de crédito rural (SICOR/Banco Central): lista as operações que
// financiaram aquele talhão, com valor, finalidade, produto, datas e instituição.
import { X, Loader2, Landmark, MapPinned, FileDown } from "lucide-react";
import { downloadText, fmtHa, geometryToKml, useFeatureDetails } from "@/lib/intel";
import type { FichaPreview } from "@/components/FichaImovel";

interface Operacao {
  ano?: number; ref_bacen?: string; emissao?: string; vencimento?: string; valor?: number;
  area_financiada_ha?: number; juros_aa?: number; finalidade?: string | null; atividade?: string | null;
  modalidade?: string | null; produto?: string | null; programa?: string | null; fonte_recursos?: string | null;
  instituicao?: string | null;
}

const brl = (v?: number) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

function vigente(venc?: string) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(venc ?? "");
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() >= Date.now();
}

export function FichaCredito({ featureId, preview, onClose }: { featureId: string; preview?: FichaPreview; onClose: () => void }) {
  const q = useFeatureDetails(featureId);
  const det = q.data;
  const p = (det?.properties_json ?? {}) as Record<string, unknown>;
  const ops = (Array.isArray(p.operacoes) ? p.operacoes : []) as Operacao[];
  const total = typeof p.valor_total === "number" ? p.valor_total : ops.reduce((s, o) => s + (o.valor ?? 0), 0);
  const nOps = typeof p["Operações vigentes"] === "number" ? (p["Operações vigentes"] as number)
    : typeof p["Operações"] === "number" ? (p["Operações"] as number) : ops.length;
  const emVigor = ops.filter((o) => vigente(o.vencimento)).length;
  const title = det?.denominacao ?? preview?.title ?? "Gleba financiada";

  const exportKml = () => {
    if (!det?.geometry_geojson) return;
    downloadText(`gleba-credito-${featureId.slice(0, 8)}.kml`, geometryToKml(det.geometry_geojson, title, {
      operacoes: nOps, valor_total: brl(total), uf: det.uf,
    }), "application/vnd.google-earth.kml+xml");
  };

  return (
    <aside className="absolute top-0 right-0 h-full w-full sm:w-[28rem] bg-card/98 backdrop-blur border-l border-border shadow-panel z-[1000] flex flex-col"
      aria-label="Ficha da gleba de crédito rural">
      <header className="px-5 pt-4 pb-3 border-b border-border">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border text-orange-700 border-orange-300 bg-orange-50 inline-flex items-center gap-1">
                <Landmark className="h-3 w-3" /> Crédito rural
              </span>
              {det?.layer_name && <span className="text-[10px] text-muted-foreground truncate">{det.layer_name}</span>}
              {q.isFetching && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> carregando</span>}
            </div>
            <h2 className="text-base font-semibold mt-1.5 leading-snug line-clamp-2">{title}</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {[det?.municipality ? `${det.municipality}/${det.uf ?? ""}` : det?.uf, det?.area_ha != null ? fmtHa(det.area_ha) : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-accent/20 text-muted-foreground" aria-label="Fechar ficha">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1.5 mt-3 text-center">
          <div className="rounded-md border border-border p-2"><div className="text-sm font-semibold">{nOps}</div><div className="text-[10px] text-muted-foreground">operações</div></div>
          <div className="rounded-md border border-border p-2"><div className="text-sm font-semibold truncate" title={brl(total)}>{brl(total).replace(/,\d{2}$/, "")}</div><div className="text-[10px] text-muted-foreground">nas operações</div></div>
          <div className="rounded-md border border-border p-2"><div className="text-sm font-semibold">{emVigor}</div><div className="text-[10px] text-muted-foreground">em vigor</div></div>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4 space-y-2">
        {q.isLoading && Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 rounded-md bg-muted/40 animate-pulse" />)}
        {ops.map((o, i) => {
          const v = vigente(o.vencimento);
          return (
            <div key={`${o.ref_bacen}-${i}`} className="rounded-md border border-border p-3 text-[11px] space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-xs">{[o.finalidade, o.produto].filter(Boolean).join(" · ") || "Operação"}</div>
                <div className="font-semibold tabular-nums whitespace-nowrap">{brl(o.valor)}</div>
              </div>
              <div className="text-muted-foreground">{[o.ano, o.atividade, o.modalidade].filter(Boolean).join(" · ")}</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-1">
                <span>Emissão: <b className="font-medium">{o.emissao || "—"}</b></span>
                <span>Vencimento: <b className="font-medium">{o.vencimento || "—"}</b>
                  {v != null && <span className={v ? "ml-1 text-emerald-700" : "ml-1 text-muted-foreground"}>{v ? "(em vigor)" : "(vencida)"}</span>}
                </span>
                {o.area_financiada_ha ? <span>Área financiada: <b className="font-medium">{fmtHa(o.area_financiada_ha)}</b></span> : null}
                {o.juros_aa ? <span>Juros: <b className="font-medium">{o.juros_aa.toLocaleString("pt-BR")}% a.a.</b></span> : null}
              </div>
              {o.programa && <div className="text-muted-foreground">Programa: {o.programa}</div>}
              {o.instituicao && <div className="text-muted-foreground">Instituição: {o.instituicao}</div>}
              {o.ref_bacen && <div className="text-muted-foreground font-mono text-[10px]">Ref. Bacen {o.ref_bacen}</div>}
            </div>
          );
        })}
        {nOps > ops.length && <p className="text-[10px] text-muted-foreground">Mostrando as {ops.length} operações mais recentes de {nOps}.</p>}
        <p className="pt-2 text-[10px] text-muted-foreground">Só operações vigentes (vencimento a partir da data da importação). O valor é o da operação inteira, que pode cobrir mais de uma gleba.</p>
        <p className="text-[10px] text-muted-foreground">Fonte: Banco Central do Brasil — SICOR (dados abertos). A base não identifica o produtor.</p>
      </div>

      <footer className="border-t border-border p-3 bg-card grid grid-cols-2 gap-1.5">
        <button type="button" onClick={exportKml} disabled={!det?.geometry_geojson}
          className="h-9 rounded-md border border-border text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-accent/10 disabled:opacity-40">
          <MapPinned className="h-3.5 w-3.5" /> KML
        </button>
        <button type="button" disabled={!det?.geometry_geojson}
          onClick={() => det?.geometry_geojson && downloadText(`gleba-credito-${featureId.slice(0, 8)}.geojson`,
            JSON.stringify({ type: "Feature", geometry: det.geometry_geojson, properties: { operacoes: ops } }), "application/geo+json")}
          className="h-9 rounded-md border border-border text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-accent/10 disabled:opacity-40">
          <FileDown className="h-3.5 w-3.5" /> GeoJSON
        </button>
      </footer>
    </aside>
  );
}
