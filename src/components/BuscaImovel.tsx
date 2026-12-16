// Busca unificada: matrícula (com UF e município), CAR, CCIR, certificação
// SIGEF ou nome do imóvel, nas bases carregadas no GeoTerra.
import { useEffect, useRef, useState } from "react";
import { Search, Loader2, X, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtCcir, fmtHa, fmtMatricula, kindMeta, useSearchProperties, type SearchHit } from "@/lib/intel";

const UFS = ["AC","AL","AM","AP","BA","CE","DF","ES","GO","MA","MG","MS","MT","PA","PB","PE","PI","PR","RJ","RN","RO","RR","RS","SC","SE","SP","TO"];
const UF_KEY = "geoterra:busca-uf";

// "-25.0955, -54.245" ou "-25,0955 -54,245" (lat, long em graus decimais)
export function parseCoord(q: string): { lat: number; lng: number } | null {
  const m = q.trim().match(/^(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1].replace(",", ".")), lng = Number(m[2].replace(",", "."));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (!m[1].match(/[.,]/) && !m[2].match(/[.,]/)) return null; // dois inteiros: provavelmente não é coordenada
  return { lat, lng };
}

function detect(q: string): { label: string; isMatricula: boolean } {
  const t = q.trim();
  if (!t) return { label: "", isMatricula: false };
  if (parseCoord(t)) return { label: "Coordenada (lat, long)", isMatricula: false };
  if (/^[A-Z]{2}-?\d{7}-?[0-9A-F]{4,}$/i.test(t)) return { label: "Código do CAR", isMatricula: false };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t)) return { label: "Certificação SIGEF", isMatricula: false };
  const d = t.replace(/\D/g, "");
  if (/^[\d.\s\-/]+$/.test(t) && d.length === 13) return { label: "CCIR (código INCRA)", isMatricula: false };
  if (/^[\d.\s\-/]+$/.test(t)) return { label: "Número da matrícula", isMatricula: true };
  return { label: "Nome do imóvel", isMatricula: false };
}

export function BuscaImovel({ onSelect, onCoordinate, initialQuery }: {
  onSelect: (hit: SearchHit) => void;
  onCoordinate?: (lat: number, lng: number) => void;
  initialQuery?: string;
}) {
  const [q, setQ] = useState(initialQuery ?? "");
  const [uf, setUf] = useState("");
  const [muni, setMuni] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const search = useSearchProperties();
  const det = detect(q);
  const ranInitial = useRef(false);

  useEffect(() => {
    try { const v = window.localStorage.getItem(UF_KEY); if (v) setUf(v); } catch { /* ignore */ }
  }, []);
  useEffect(() => { try { window.localStorage.setItem(UF_KEY, uf); } catch { /* ignore */ } }, [uf]);

  const run = async (query = q) => {
    if (query.trim().length < 2) return;
    setError(null);
    const c = parseCoord(query);
    if (c && onCoordinate) { setHits(null); onCoordinate(c.lat, c.lng); return; }
    try {
      const r = await search.mutateAsync({ q: query.trim(), uf: detect(query).isMatricula ? uf : undefined, municipio: detect(query).isMatricula ? muni : undefined });
      setHits(r);
      if (r.length === 1) { onSelect(r[0]); }
    } catch (e) {
      setHits(null);
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (initialQuery && !ranInitial.current) { ranInitial.current = true; setQ(initialQuery); void run(initialQuery); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  return (
    <div className="space-y-2">
      <form onSubmit={(e) => { e.preventDefault(); void run(); }} className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setHits(null); setError(null); }}
          placeholder="Matrícula, CAR, CCIR, coordenada ou nome"
          aria-label="Buscar imóvel por matrícula, CAR, CCIR, certificação ou nome"
          className="h-10 w-full rounded-md border border-input bg-background/70 pl-9 pr-16 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        {q && (
          <button type="button" aria-label="Limpar" onClick={() => { setQ(""); setHits(null); setError(null); }}
            className="absolute right-9 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button type="submit" aria-label="Buscar" disabled={search.isPending || q.trim().length < 2}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 grid place-items-center rounded bg-primary text-primary-foreground disabled:opacity-40">
          {search.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
        </button>
      </form>

      {det.label && <div className="text-[10px] text-muted-foreground px-0.5">Buscando por: <span className="font-medium text-foreground">{det.label}</span></div>}

      {det.isMatricula && (
        <div className="grid grid-cols-[5rem,1fr] gap-1.5">
          <select value={uf} onChange={(e) => setUf(e.target.value)} aria-label="UF"
            className="h-8 rounded-md border border-input bg-background/70 px-2 text-xs">
            <option value="">UF</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
          <input value={muni} onChange={(e) => setMuni(e.target.value)} placeholder="Município onde fica o imóvel"
            aria-label="Município"
            className="h-8 rounded-md border border-input bg-background/70 px-2 text-xs placeholder:text-muted-foreground" />
        </div>
      )}

      {error && <p className="text-[11px] text-destructive">{error}</p>}
      {hits && hits.length === 0 && (
        <p className="text-[11px] text-muted-foreground">
          Nada encontrado. A matrícula só aparece se estiver no SIGEF ou declarada no CAR; tente o código do CAR, o CCIR ou navegue pelo mapa.
        </p>
      )}
      {hits && hits.length > 1 && (
        <ul className="max-h-64 overflow-auto rounded-md border border-border divide-y divide-border bg-background/60">
          {hits.map((h) => {
            const km = kindMeta(h.kind);
            return (
              <li key={h.feature_id}>
                <button onClick={() => onSelect(h)} className="w-full text-left px-2.5 py-2 hover:bg-accent/10 flex gap-2">
                  <span className="mt-0.5 text-[9px] h-fit font-semibold uppercase px-1 rounded border shrink-0"
                    style={{ color: km.color, borderColor: `${km.color}55` }}>{km.short}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium truncate">{h.denominacao ?? h.external_id ?? "Imóvel"}</span>
                    <span className={cn("block text-[10px] text-muted-foreground truncate")}>
                      {[h.matriculas?.length ? `Mat. ${h.matriculas.map(fmtMatricula).join(", ")}` : null,
                        h.ccir ? `CCIR ${fmtCcir(h.ccir)}` : null,
                        h.area_ha != null ? fmtHa(h.area_ha) : null].filter(Boolean).join(" · ")}
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground"><MapPin className="h-2.5 w-2.5" />{h.municipality ?? "—"}/{h.uf ?? "—"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
