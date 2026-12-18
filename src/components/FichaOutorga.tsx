// Ficha de uma outorga de água (ponto do SNIRH/ANA): não é imóvel, então não tem
// matrícula, confrontantes nem restrições — mostra o ato, a validade e o uso.
import { Fragment } from "react";
import { X, Loader2, Droplets, MapPinned, FileDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadText, geometryToKml, useFeatureDetails } from "@/lib/intel";
import type { FichaPreview } from "@/components/FichaImovel";

type P = Record<string, unknown>;

const str = (v: unknown) => (v == null || v === "" ? null : String(v).trim() || null);
const num = (v: unknown) => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const fmtNum = (n: number | null, unit: string, digits = 2) =>
  n == null ? null : `${n.toLocaleString("pt-BR", { maximumFractionDigits: digits })} ${unit}`;

// As bases trazem data como "dd/mm/aaaa" (estaduais) ou milissegundos (federais).
function parseDate(v: unknown): Date | null {
  if (v == null || v === "") return null;
  const s = String(v).trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  if (/^\d{9,}$/.test(s)) return new Date(Number(s));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
const fmtDate = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR") : null);

export function FichaOutorga({ featureId, preview, onClose }: {
  featureId: string;
  preview?: FichaPreview;
  onClose: () => void;
}) {
  const q = useFeatureDetails(featureId);
  const det = q.data;
  const p: P = (det?.properties_json as P) ?? {};

  const ato = [str(p.out_tp_ato), str(p.out_nu_ato)].filter(Boolean).join(" nº ") || det?.external_id || preview?.code || null;
  const orgao = [str(p.org_nm), str(p.org_uf) && str(p.org_uf) !== "BR" ? str(p.org_uf) : null].filter(Boolean).join(" / ") || null;
  const inicio = parseDate(p.out_dt_outorgainicial);
  const fim = parseDate(p.out_dt_outorgafinal);
  const vigente = fim ? fim.getTime() >= Date.now() : null;
  const tipo = str(p.tsu_ds) ?? (p.asb_nu_profundidadefinal != null || p.int_nu_siagas != null ? "Subterrânea" : null);
  const title = str(p.emp_nm_empreendimento) ?? det?.denominacao ?? preview?.title ?? "Outorga de água";
  const muni = det ? `${det.municipality ?? "—"}/${det.uf ?? "—"}` : preview?.municipio ?? null;
  const lat = num(p.int_nu_latitude), lon = num(p.int_nu_longitude);

  const rows: [string, string | null][] = [
    ["Ato", ato],
    ["Órgão", orgao],
    ["Situação do uso", str(p.tsp_ds)],
    ["Início", fmtDate(inicio)],
    ["Validade", fmtDate(fim)],
    ["Finalidade", str(p.tfn_ds)],
    ["Interferência", str(p.tin_ds)],
    ["Tipo", tipo],
    ["Domínio", str(p.tdm_ds)],
    ["Corpo hídrico", str(p.int_nm_corpohidrico)],
    ["Tipo do corpo hídrico", str(p.tch_ds)],
    ["Vazão máxima", fmtNum(num(p.int_qt_vazaomaxima), "m³/h")],
    ["Vazão média", fmtNum(num(p.int_qt_vazaomedia), "m³/h")],
    ["Volume anual", fmtNum(num(p.int_qt_volumeanual), "m³", 0)],
    ["Profundidade do poço", fmtNum(num(p.asb_nu_profundidadefinal), "m")],
    ["Aquífero", str(p.tap_ds)],
    ["Comitê de bacia", str(p.ing_nm_comiteestadual) ?? str(p.ing_nm_comitefederal)],
    ["Região hidrográfica", str(p.ing_nm_regiao_hidro)],
    ["CNARH", str(p.int_nu_cnarh)],
    ["SIAGAS", str(p.int_nu_siagas)],
    ["Coordenada", lat != null && lon != null ? `${lat.toFixed(6)}, ${lon.toFixed(6)}` : null],
  ];

  const exportKml = () => {
    if (!det?.geometry_geojson) return;
    downloadText(`outorga-${(ato ?? "ponto").replace(/[^\w-]+/g, "_")}.kml`,
      geometryToKml(det.geometry_geojson, title, { ato, municipio: det.municipality, uf: det.uf }),
      "application/vnd.google-earth.kml+xml");
  };

  return (
    <aside className="absolute top-0 right-0 h-full w-full sm:w-[28rem] bg-card/98 backdrop-blur border-l border-border shadow-panel z-[1000] flex flex-col"
      aria-label="Ficha da outorga">
      <header className="px-5 pt-4 pb-3 border-b border-border">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border text-sky-700 border-sky-300 bg-sky-50 inline-flex items-center gap-1">
                <Droplets className="h-3 w-3" /> Outorga de água
              </span>
              {det?.layer_name && <span className="text-[10px] text-muted-foreground truncate">{det.layer_name}</span>}
              {q.isFetching && (
                <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> carregando
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold mt-1.5 leading-snug line-clamp-2">{title}</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{muni}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-accent/20 text-muted-foreground" aria-label="Fechar ficha">
            <X className="h-4 w-4" />
          </button>
        </div>
        {vigente != null && (
          <div className={cn("mt-3 rounded-lg border px-3 py-2 text-xs font-medium",
            vigente ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-800")}>
            {vigente ? `Vigente até ${fmtDate(fim)}` : `Vencida em ${fmtDate(fim)}`}
          </div>
        )}
      </header>

      <div className="flex-1 overflow-auto px-5 py-3">
        {q.isLoading ? (
          <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-5 rounded bg-muted/40 animate-pulse" />)}</div>
        ) : (
          <dl className="grid grid-cols-[9.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <Fragment key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium break-words">{v}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <p className="mt-4 text-[10px] text-muted-foreground">Fonte: ANA / SNIRH (cadastro de outorgas). Dados como publicados pela fonte.</p>
      </div>

      <footer className="border-t border-border p-3 bg-card grid grid-cols-2 gap-1.5">
        <button type="button" onClick={exportKml} disabled={!det?.geometry_geojson}
          className="h-9 rounded-md border border-border text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-accent/10 disabled:opacity-40">
          <MapPinned className="h-3.5 w-3.5" /> KML
        </button>
        <button type="button" disabled={!det?.geometry_geojson}
          onClick={() => det?.geometry_geojson && downloadText(`outorga-${(ato ?? "ponto").replace(/[^\w-]+/g, "_")}.geojson`,
            JSON.stringify({ type: "Feature", geometry: det.geometry_geojson, properties: p }), "application/geo+json")}
          className="h-9 rounded-md border border-border text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-accent/10 disabled:opacity-40">
          <FileDown className="h-3.5 w-3.5" /> GeoJSON
        </button>
      </footer>
    </aside>
  );
}
