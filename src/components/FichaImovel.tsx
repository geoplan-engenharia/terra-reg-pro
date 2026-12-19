// Ficha do imóvel: a partir de uma feição do mapa (CAR, SIGEF...) ou de um
// imóvel da carteira, mostra matrícula, confrontantes, restrições, crédito
// rural e outorgas, com exportações e o atalho para monitorar.
import { Fragment, useMemo, useState } from "react";
import {
  X, Loader2, Copy, Check, FileDown, MapPinned, ShieldAlert, Users, Landmark, Droplets,
  BadgeCheck, AlertTriangle, ExternalLink, BookmarkPlus, ChevronRight, Info, Eye,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useClients } from "@/lib/queries";
import { useImportFeatureAsProperty } from "@/lib/layer-queries";
import { useAuth } from "@/lib/auth";
import {
  CONFIANCA_META, downloadText, fmtCcir, fmtHa, fmtMatricula, geometryToKml, kindMeta,
  useFeatureDetails, usePropertyIntel, type IntelParcel, type IntelTarget, type PropertyIntel,
} from "@/lib/intel";
import { exportFichaPDF } from "@/lib/ficha-pdf";

export interface FichaPreview {
  title?: string | null;
  code?: string | null;
  municipio?: string | null;
  area_ha?: number | null;
  kind?: string | null;
  layerName?: string | null;
}

type Tab = "resumo" | "confrontantes" | "restricoes" | "mais";

export function FichaImovel({
  featureId,
  propertyId,
  preview,
  onClose,
  onImported,
  onHighlight,
  onFocusFeature,
}: {
  featureId?: string | null;
  propertyId?: string | null;
  preview?: FichaPreview;
  onClose: () => void;
  onImported?: (propertyId: string) => void;
  onHighlight?: (featureIds: string[]) => void;
  onFocusFeature?: (featureId: string, preview: FichaPreview) => void;
}) {
  const target: IntelTarget | null = featureId ? { featureId } : propertyId ? { propertyId } : null;
  const intelQ = usePropertyIntel(target);
  const detailsQ = useFeatureDetails(featureId ?? null);
  const [tab, setTab] = useState<Tab>("resumo");
  const intel = intelQ.data;
  const det = detailsQ.data;

  const kind = det?.kind ?? (preview?.kind as string | undefined) ?? null;
  const km = kindMeta(kind);
  const title = det?.denominacao ?? preview?.title ?? det?.external_id ?? preview?.code ?? "Imóvel";
  const code = det?.external_id ?? preview?.code ?? null;
  const muni = det ? `${det.municipality ?? "—"}/${det.uf ?? "—"}` : preview?.municipio ?? null;
  const area = intel?.area_ha ?? det?.area_ha ?? preview?.area_ha ?? null;

  const counts = intel?.resumo;
  const tabs: { id: Tab; label: string; n?: number; alert?: boolean }[] = [
    { id: "resumo", label: "Resumo" },
    { id: "confrontantes", label: "Confrontantes", n: counts?.confrontantes },
    { id: "restricoes", label: "Restrições", n: counts?.restricoes, alert: (counts?.restricoes ?? 0) > 0 },
    { id: "mais", label: "Mais dados" },
  ];

  const highlightNeighbors = () => {
    if (!intel || !onHighlight) return;
    onHighlight(intel.confrontantes.map((c) => c.feature_id));
    toast.success(`${intel.confrontantes.length} confrontante(s) destacados no mapa.`);
  };

  const exportKml = () => {
    if (!det?.geometry_geojson) return;
    downloadText(`${slug(code ?? title)}.kml`, geometryToKml(det.geometry_geojson, title, {
      codigo: code, matriculas: intel?.matriculas.map((m) => m.matricula).join(", "),
      municipio: det.municipality, uf: det.uf, area_ha: area,
    }), "application/vnd.google-earth.kml+xml");
  };
  const exportGeoJSON = () => {
    if (!det?.geometry_geojson) return;
    downloadText(`${slug(code ?? title)}.geojson`, JSON.stringify({
      type: "Feature", geometry: det.geometry_geojson,
      properties: { codigo: code, denominacao: det.denominacao, matriculas: det.matriculas, municipio: det.municipality, uf: det.uf },
    }), "application/geo+json");
  };
  const exportPdf = () => {
    if (!intel) return;
    const blob = exportFichaPDF({
      title, subtitle: [km.label, code, muni, fmtHa(area)].filter(Boolean).join(" · "),
      intel, feature: det ?? null,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `ficha-${slug(code ?? title)}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <aside
      className="absolute top-0 right-0 h-full w-full sm:w-[28rem] bg-card/98 backdrop-blur border-l border-border shadow-panel z-[1000] flex flex-col"
      aria-label="Ficha do imóvel"
    >
      {/* Cabeçalho */}
      <header className="px-5 pt-4 pb-3 border-b border-border">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border"
                style={{ color: km.color, borderColor: `${km.color}55`, background: `${km.color}14` }}>
                {km.short}
              </span>
              {det?.status_label && (
                <span className="text-[10px] text-muted-foreground truncate max-w-[14rem]" title={det.status_label}>
                  {det.status_label}
                </span>
              )}
              {(intelQ.isFetching || detailsQ.isFetching) && (
                <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> consultando bases
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold mt-1.5 leading-snug line-clamp-2">{title}</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
              {[muni, area != null ? fmtHa(area) : null].filter(Boolean).join(" · ")}
            </p>
            {code && <CopyLine label={kind === "car" ? "CAR" : "Código"} value={code} className="mt-1.5" />}
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-accent/20 text-muted-foreground" aria-label="Fechar ficha">
            <X className="h-4 w-4" />
          </button>
        </div>

        <MatriculaHero intel={intel} loading={intelQ.isLoading} error={intelQ.error as Error | null} />

        {counts && (
          <div className="grid grid-cols-4 gap-1.5 mt-3">
            <Chip icon={ShieldAlert} label="Restrições" n={counts.restricoes} tone={counts.restricoes ? "bad" : "ok"} onClick={() => setTab("restricoes")} />
            <Chip icon={Users} label="Vizinhos" n={counts.confrontantes} onClick={() => setTab("confrontantes")} />
            <Chip icon={Landmark} label="Crédito" n={counts.credito_rural} tone={counts.credito_rural ? "warn" : undefined} onClick={() => setTab("mais")} />
            <Chip icon={Droplets} label="Outorgas" n={counts.outorgas} onClick={() => setTab("mais")} />
          </div>
        )}
      </header>

      <nav className="flex border-b border-border px-2" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("relative px-3 py-2.5 text-xs font-medium transition",
              tab === t.id ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {t.label}
            {t.n != null && (
              <span className={cn("ml-1.5 rounded-full px-1.5 text-[10px]",
                t.alert ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground")}>{t.n}</span>
            )}
            {tab === t.id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded bg-primary" />}
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-auto">
        {intelQ.isLoading && <SkeletonList />}
        {intel && tab === "resumo" && <ResumoTab intel={intel} onFocus={onFocusFeature} />}
        {intel && tab === "confrontantes" && (
          <ConfrontantesTab intel={intel} onHighlight={onHighlight ? highlightNeighbors : undefined} onFocus={onFocusFeature} />
        )}
        {intel && tab === "restricoes" && <RestricoesTab intel={intel} />}
        {tab === "mais" && <MaisTab intel={intel ?? null} details={det ?? null} kind={kind} code={code} onFocus={onFocusFeature} />}
      </div>

      <footer className="border-t border-border p-3 space-y-2 bg-card">
        <div className="grid grid-cols-3 gap-1.5">
          <ActionBtn icon={FileDown} label="Ficha PDF" onClick={exportPdf} disabled={!intel} />
          <ActionBtn icon={MapPinned} label="KML" onClick={exportKml} disabled={!det?.geometry_geojson} />
          <ActionBtn icon={FileDown} label="GeoJSON" onClick={exportGeoJSON} disabled={!det?.geometry_geojson} />
        </div>
        {featureId && <SalvarNaCarteira featureId={featureId} defaultName={title} onImported={onImported} />}
      </footer>
    </aside>
  );
}

// ---------- blocos ----------
function MatriculaHero({ intel, loading, error }: { intel?: PropertyIntel; loading: boolean; error: Error | null }) {
  if (error) {
    return (
      <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive flex gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" /> {error.message}
      </div>
    );
  }
  if (loading || !intel) {
    return <div className="mt-3 h-[74px] rounded-lg bg-muted/40 animate-pulse" />;
  }
  const best = intel.matriculas[0];
  if (!best) {
    return (
      <div className="mt-3 rounded-lg border border-dashed border-border p-3">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Matrícula</div>
        <div className="text-sm font-medium mt-1">Não encontrada nas bases carregadas</div>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Sem parcela SIGEF coincidente nem matrícula declarada. Confira os confrontantes e a certidão do cartório.
        </p>
      </div>
    );
  }
  const meta = CONFIANCA_META[best.confianca];
  const all = intel.matriculas.filter((m) => m.confianca === best.confianca);
  return (
    <div className="mt-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
          Matrícula{all.length > 1 ? "s" : ""}
        </div>
        <span title={meta.hint} className={cn("inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border", meta.cls)}>
          <BadgeCheck className="h-3 w-3" /> {meta.label}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {all.map((m) => (
          <CopyValue key={m.matricula} value={m.matricula} display={fmtMatricula(m.matricula)}
            className="text-2xl font-semibold tracking-tight tabular-nums text-primary" />
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground mt-1">
        Fonte: {best.fonte.toUpperCase()}
        {best.denominacao ? ` · ${best.denominacao}` : ""}
        {best.ccir ? ` · CCIR ${fmtCcir(best.ccir)}` : ""}
      </p>
      {intel.matriculas.length > all.length && (
        <p className="text-[11px] text-muted-foreground mt-1">
          Outras pistas: {intel.matriculas.filter((m) => m.confianca !== best.confianca)
            .map((m) => `${fmtMatricula(m.matricula)} (${m.confianca})`).join(", ")}
        </p>
      )}
    </div>
  );
}

function ResumoTab({ intel, onFocus }: { intel: PropertyIntel; onFocus?: (id: string, p: FichaPreview) => void }) {
  const flags = [
    { ok: intel.resumo.embargos === 0, label: intel.resumo.embargos ? `${intel.resumo.embargos} embargo(s) ou auto(s) do IBAMA` : "Sem embargo do IBAMA nas camadas carregadas" },
    { ok: intel.resumo.desmatamento === 0, label: intel.resumo.desmatamento ? `${intel.resumo.desmatamento} registro(s) de desmatamento` : "Sem desmatamento PRODES/DETER sobre o imóvel" },
    { ok: intel.resumo.areas_protegidas === 0, label: intel.resumo.areas_protegidas ? `${intel.resumo.areas_protegidas} sobreposição(ões) com UC, TI ou quilombo` : "Sem sobreposição com UC, terra indígena ou quilombo" },
  ];
  return (
    <div className="p-4 space-y-4">
      <ul className="space-y-1.5">
        {flags.map((f) => (
          <li key={f.label} className="flex items-start gap-2 text-xs">
            {f.ok ? <Check className="h-3.5 w-3.5 text-emerald-500 mt-0.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 text-destructive mt-0.5 shrink-0" />}
            <span className={f.ok ? "text-muted-foreground" : "font-medium"}>{f.label}</span>
          </li>
        ))}
      </ul>

      <Section title="Registros fundiários sobrepostos" empty="Nenhuma parcela SIGEF/SNCI sobre o imóvel.">
        {intel.fundiario.map((p) => (
          <ParcelRow key={p.feature_id} p={p} right={p.pct_imovel != null ? `${p.pct_imovel}% do imóvel` : undefined} onFocus={onFocus} />
        ))}
      </Section>

      {intel.car.length > 0 && (
        <Section title="Outros CAR sobrepostos">
          {intel.car.map((p) => (
            <ParcelRow key={p.feature_id} p={{ ...p, base: "car" }} right={p.pct_imovel != null ? `${p.pct_imovel}% do imóvel` : undefined} onFocus={onFocus} />
          ))}
        </Section>
      )}

      <p className="text-[10px] text-muted-foreground flex gap-1.5">
        <Info className="h-3 w-3 shrink-0 mt-0.5" />
        Consulta feita sobre as camadas carregadas no GeoTerra em {new Date(intel.gerado_em).toLocaleString("pt-BR")}.
        O CAR é autodeclaratório; a área oficial é a da matrícula ou do SIGEF.
      </p>
    </div>
  );
}

function ConfrontantesTab({ intel, onHighlight, onFocus }: {
  intel: PropertyIntel; onHighlight?: () => void; onFocus?: (id: string, p: FichaPreview) => void;
}) {
  const withMat = intel.confrontantes.filter((c) => c.matriculas?.length).length;
  const copyAll = async () => {
    const txt = intel.confrontantes.map((c) =>
      [c.lado ?? "—", (c.base ?? "").toUpperCase(), c.denominacao ?? "—",
        `matrícula ${(c.matriculas ?? []).map(fmtMatricula).join(", ") || "—"}`,
        c.certificacao ?? c.external_id ?? ""].join(" · ")).join("\n");
    await navigator.clipboard.writeText(txt);
    toast.success("Lista de confrontantes copiada.");
  };
  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {intel.confrontantes.length} confrontante(s) · {withMat} com matrícula
        </p>
        <div className="flex gap-1.5">
          {onHighlight && intel.confrontantes.length > 0 && (
            <button onClick={onHighlight} className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border text-[11px] hover:bg-accent/10">
              <Eye className="h-3 w-3" /> Destacar
            </button>
          )}
          {intel.confrontantes.length > 0 && (
            <button onClick={copyAll} className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border text-[11px] hover:bg-accent/10">
              <Copy className="h-3 w-3" /> Copiar lista
            </button>
          )}
        </div>
      </div>
      {intel.confrontantes.length === 0 && <Empty text="Nenhum confrontante encontrado nas camadas SIGEF, SNCI e CAR carregadas." />}
      <div className="space-y-1.5">
        {intel.confrontantes.map((c) => (
          <ParcelRow key={c.feature_id} p={c} left={c.lado ?? "—"} onFocus={onFocus} />
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">
        Georreferenciamento (SIGEF/SNCI) tem prioridade: vizinhos do CAR que coincidem com uma parcela certificada não são repetidos.
      </p>
    </div>
  );
}

function RestricoesTab({ intel }: { intel: PropertyIntel }) {
  if (!intel.restricoes.length) return <div className="p-4"><Empty text="Nenhuma restrição ambiental ou territorial sobre o imóvel nas camadas carregadas." ok /></div>;
  return (
    <div className="p-4 space-y-2">
      {intel.restricoes.map((r) => {
        const km = kindMeta(r.kind);
        const props = Object.entries(r.properties ?? {}).filter(([, v]) => v != null && v !== "" && typeof v !== "object").slice(0, 8);
        return (
          <details key={r.feature_id} className="group rounded-lg border border-border bg-card/60 open:bg-card">
            <summary className="list-none cursor-pointer p-3 flex items-start gap-2.5">
              <span className="mt-1 h-2.5 w-2.5 rounded-full shrink-0" style={{ background: km.color }} />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold">{km.label}</div>
                <div className="text-[11px] text-muted-foreground truncate">{r.denominacao ?? r.external_id ?? r.layer}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-semibold tabular-nums">{fmtHa(r.inter_ha)}</div>
                <div className="text-[10px] text-muted-foreground">{r.pct_imovel}% do imóvel</div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground mt-0.5 transition group-open:rotate-90" />
            </summary>
            <dl className="px-3 pb-3 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[11px]">
              <dt className="text-muted-foreground">Fonte</dt><dd className="truncate">{r.layer}</dd>
              {props.map(([k, v]) => (<Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{String(v)}</dd></Fragment>))}
            </dl>
          </details>
        );
      })}
    </div>
  );
}

// chaves internas das glebas do SICOR que não devem aparecer no resumo
const CREDITO_HIDE = new Set(["nome", "situacao", "ultimo_ano", "valor_total", "vigente_ate", "operacoes"]);

function MaisTab({ intel, details, kind, code, onFocus }: {
  intel: PropertyIntel | null; details: ReturnType<typeof useFeatureDetails>["data"] | null; kind: string | null; code: string | null;
  onFocus?: (featureId: string, preview: FichaPreview) => void;
}) {
  const props = Object.entries(details?.properties_json ?? {}).filter(([, v]) => v != null && v !== "" && typeof v !== "object");
  return (
    <div className="p-4 space-y-4">
      <Section title="Crédito rural sobre o imóvel" empty="Nenhuma gleba de crédito rural nas camadas carregadas.">
        {intel?.credito_rural.map((c) => (
          <button type="button" key={c.feature_id} disabled={!onFocus}
            onClick={() => onFocus?.(c.feature_id, { title: c.denominacao ?? "Gleba financiada", code: c.external_id, kind: "credito_rural", area_ha: c.area_ha })}
            className="w-full text-left rounded-md border border-border p-2.5 text-[11px] hover:bg-accent/10 disabled:hover:bg-transparent">
            <div className="flex justify-between gap-2">
              <span className="font-medium">{c.denominacao ?? c.layer}</span>
              <span className="tabular-nums shrink-0">{fmtHa(c.inter_ha)} · {c.pct_imovel}%</span>
            </div>
            <div className="text-muted-foreground mt-0.5">
              {Object.entries(c.properties ?? {}).filter(([k, v]) => !CREDITO_HIDE.has(k) && v != null && v !== "" && typeof v !== "object")
                .slice(0, 5).map(([k, v]) => `${k}: ${v}`).join(" · ")}
            </div>
            {onFocus && <div className="text-primary mt-1">ver operações</div>}
          </button>
        ))}
      </Section>
      <Section title="Outorgas de água (até 2 km)" empty="Nenhuma outorga nas camadas carregadas.">
        {intel?.outorgas.map((o) => (
          <div key={o.feature_id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5 text-[11px]">
            <div className="min-w-0"><div className="font-medium truncate">{o.denominacao ?? o.external_id ?? o.layer}</div>
              <div className="text-muted-foreground truncate">{o.status ?? o.layer}</div></div>
            <span className={cn("shrink-0 text-[10px] px-1.5 py-0.5 rounded border",
              o.dentro ? "border-primary/40 text-primary" : "border-border text-muted-foreground")}>
              {o.dentro ? "no imóvel" : `${o.dist_m} m`}
            </span>
          </div>
        ))}
      </Section>

      {(kind === "car" || kind === "sigef") && code && (
        <div className="flex flex-wrap gap-1.5">
          {kind === "car" && (
            <a className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border text-[11px] hover:bg-accent/10"
              href={`https://consultapublica.car.gov.br/publico/imoveis/index?codigo=${encodeURIComponent(code)}`} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3 w-3" /> Consulta pública do CAR
            </a>
          )}
          {kind === "sigef" && details?.certificacao && (
            <a className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border text-[11px] hover:bg-accent/10"
              href={`https://sigef.incra.gov.br/geo/parcela/detalhe/${encodeURIComponent(details.certificacao)}/`} target="_blank" rel="noreferrer">
              <ExternalLink className="h-3 w-3" /> Parcela no SIGEF
            </a>
          )}
        </div>
      )}

      {props.length > 0 && (
        <Section title={`Dados da base (${details?.layer_name ?? ""})`}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[11px] rounded-md border border-border p-2.5">
            {props.map(([k, v]) => (<Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-all">{String(v)}</dd></Fragment>))}
          </dl>
        </Section>
      )}
    </div>
  );
}

function SalvarNaCarteira({ featureId, defaultName, onImported }: {
  featureId: string; defaultName: string; onImported?: (id: string) => void;
}) {
  const { canEditProperties } = useAuth();
  const { data: clients = [] } = useClients();
  const importMut = useImportFeatureAsProperty();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [clientId, setClientId] = useState("");
  if (!canEditProperties) return null;
  const save = async () => {
    try {
      const id = await importMut.mutateAsync({ feature_id: featureId, client_id: clientId || null, name: name.trim() || defaultName });
      toast.success("Imóvel salvo na carteira. Ative o monitoramento para receber alertas.");
      setOpen(false);
      onImported?.(id);
    } catch (e) { toast.error((e as Error).message); }
  };
  if (!open) {
    return (
      <button onClick={() => { setName(defaultName); setOpen(true); }}
        className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition">
        <BookmarkPlus className="h-4 w-4" /> Salvar na carteira
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome do imóvel"
        className="h-9 w-full rounded-md border border-input bg-input/40 px-3 text-sm" />
      <select value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label="Cliente"
        className="h-9 w-full rounded-md border border-input bg-input/40 px-3 text-sm">
        <option value="">Sem cliente vinculado</option>
        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <div className="flex gap-2">
        <button onClick={() => setOpen(false)} disabled={importMut.isPending}
          className="flex-1 h-9 rounded-md border border-border text-sm hover:bg-accent/10 disabled:opacity-50">Cancelar</button>
        <button onClick={save} disabled={importMut.isPending}
          className="flex-1 inline-flex items-center justify-center gap-2 h-9 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50">
          {importMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookmarkPlus className="h-4 w-4" />} Salvar
        </button>
      </div>
    </div>
  );
}

// ---------- peças pequenas ----------
function ParcelRow({ p, left, right, onFocus }: {
  p: IntelParcel; left?: string; right?: string; onFocus?: (id: string, prev: FichaPreview) => void;
}) {
  const base = (p.base ?? p.kind ?? "").toLowerCase();
  const km = kindMeta(base);
  const mats = (p.matriculas ?? []).map(fmtMatricula);
  return (
    <div className="rounded-lg border border-border bg-card/60 p-2.5 flex items-start gap-2.5">
      {left && <span className="w-16 shrink-0 text-[11px] font-medium text-muted-foreground pt-0.5">{left}</span>}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[9px] font-semibold uppercase px-1 rounded border" style={{ color: km.color, borderColor: `${km.color}55` }}>{km.short}</span>
          <span className="text-xs font-medium truncate">{p.denominacao ?? p.external_id ?? "Sem denominação"}</span>
        </div>
        <div className="text-[11px] mt-0.5 flex flex-wrap gap-x-2">
          {mats.length ? (
            <span className="font-semibold text-primary">Matrícula {mats.join(", ")}</span>
          ) : <span className="text-muted-foreground">Sem matrícula na base</span>}
          {p.ccir && <span className="text-muted-foreground">CCIR {fmtCcir(p.ccir)}</span>}
          {p.area_ha != null && <span className="text-muted-foreground">{fmtHa(p.area_ha)}</span>}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        {right && <span className="text-[10px] text-muted-foreground">{right}</span>}
        {mats.length > 0 && <CopyIcon value={(p.matriculas ?? []).join(", ")} label="Copiar matrícula" />}
        {onFocus && (
          <button onClick={() => onFocus(p.feature_id, { title: p.denominacao, code: p.external_id, kind: base, area_ha: p.area_ha })}
            className="text-[10px] text-primary hover:underline">ver ficha</button>
        )}
      </div>
    </div>
  );
}

function Section({ title, empty, children }: { title: string; empty?: string; children?: React.ReactNode }) {
  const arr = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <section>
      <h3 className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">{title}</h3>
      {arr.length ? <div className="space-y-1.5">{children}</div> : empty ? <Empty text={empty} /> : null}
    </section>
  );
}

function Empty({ text, ok }: { text: string; ok?: boolean }) {
  return (
    <div className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted-foreground flex gap-2">
      {ok ? <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" /> : <Info className="h-3.5 w-3.5 shrink-0" />} {text}
    </div>
  );
}

function Chip({ icon: Icon, label, n, tone, onClick }: {
  icon: React.ElementType; label: string; n: number; tone?: "ok" | "bad" | "warn"; onClick?: () => void;
}) {
  return (
    <button onClick={onClick}
      className={cn("rounded-md border p-1.5 text-left transition hover:bg-accent/10",
        tone === "bad" ? "border-destructive/40 bg-destructive/5" : tone === "warn" ? "border-amber-500/40 bg-amber-500/5" : "border-border")}>
      <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-muted-foreground"><Icon className="h-3 w-3" />{label}</div>
      <div className={cn("text-sm font-semibold tabular-nums", tone === "bad" && "text-destructive")}>{n}</div>
    </button>
  );
}

function ActionBtn({ icon: Icon, label, onClick, disabled }: { icon: React.ElementType; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex items-center justify-center gap-1.5 h-8 rounded-md border border-border text-[11px] font-medium hover:bg-accent/10 disabled:opacity-40 disabled:cursor-not-allowed">
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  );
}

function CopyValue({ value, display, className }: { value: string; display: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button title="Copiar" className={cn("inline-flex items-center gap-1.5 hover:opacity-80", className)}
      onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); }}>
      {display}
      {done ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 opacity-50" />}
    </button>
  );
}

function CopyIcon({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button aria-label={label} title={label} className="p-1 rounded hover:bg-accent/20 text-muted-foreground"
      onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1200); }}>
      {done ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function CopyLine({ label, value, className }: { label: string; value: string; className?: string }) {
  const short = useMemo(() => (value.length > 34 ? `${value.slice(0, 22)}…${value.slice(-8)}` : value), [value]);
  return (
    <div className={cn("flex items-center gap-1.5 text-[11px]", className)}>
      <span className="text-muted-foreground">{label}</span>
      <code className="font-mono text-[11px] truncate" title={value}>{short}</code>
      <CopyIcon value={value} label={`Copiar ${label}`} />
    </div>
  );
}

function SkeletonList() {
  return (
    <div className="p-4 space-y-2">
      {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-lg bg-muted/40 animate-pulse" />)}
    </div>
  );
}

function slug(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "imovel";
}
