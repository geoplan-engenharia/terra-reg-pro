// Controle de camadas agrupado por base. O botão do grupo liga/desliga todas
// as camadas dele (como SIGEF, CAR, Ambiental...); a seta mostra cada camada.
import { useMemo, useState } from "react";
import { Layers, Eye, EyeOff, Crosshair, RotateCcw, ChevronDown } from "lucide-react";
import type { DataLayer } from "@/lib/layer-queries";
import { GROUP_META, kindMeta, type LayerGroup } from "@/lib/intel";
import { cn } from "@/lib/utils";

export function LayerControl({
  layers,
  activeIds,
  onToggle,
  onToggleMany,
  onZoom,
  onClearAll,
  onReset,
}: {
  layers: DataLayer[];
  activeIds: Record<string, boolean>;
  onToggle: (id: string) => void;
  onToggleMany: (ids: string[], on: boolean) => void;
  onZoom: (layer: DataLayer) => void;
  onActivateAll?: () => void;
  onClearAll: () => void;
  onReset?: () => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const activeCount = layers.filter((l) => activeIds[l.id]).length;

  const groups = useMemo(() => {
    const m = new Map<LayerGroup, DataLayer[]>();
    for (const l of layers) {
      const g = ((l.group_key as LayerGroup) ?? "outros") in GROUP_META ? (l.group_key as LayerGroup) : "outros";
      m.set(g, [...(m.get(g) ?? []), l]);
    }
    return [...m.entries()].sort((a, b) => GROUP_META[a[0]].order - GROUP_META[b[0]].order);
  }, [layers]);

  return (
    <div className="rounded-lg border border-border bg-card/95 backdrop-blur shadow-panel">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 text-primary shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider truncate">Camadas</span>
          <span className="text-[10px] text-muted-foreground">{activeCount} ligada{activeCount === 1 ? "" : "s"}</span>
        </div>
        <div className="flex items-center gap-0.5">
          <button type="button" onClick={onClearAll} disabled={activeCount === 0} title="Desligar todas"
            className="p-1 rounded-md hover:bg-accent/30 text-muted-foreground hover:text-foreground transition disabled:opacity-30">
            <EyeOff className="h-3.5 w-3.5" />
          </button>
          {onReset && (
            <button type="button" onClick={onReset} title="Restaurar camadas (limpa preferências locais)"
              className="p-1 rounded-md hover:bg-accent/30 text-muted-foreground hover:text-foreground transition">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {layers.length === 0 ? (
        <p className="text-[11px] text-muted-foreground px-3 py-3">
          Nenhuma camada disponível ainda. O administrador importa as bases oficiais em Admin → Integrações.
        </p>
      ) : (
        <>
          {/* Atalhos por base */}
          <div className="flex flex-wrap gap-1.5 p-2.5 border-b border-border">
            {groups.map(([g, ls]) => {
              const on = ls.filter((l) => activeIds[l.id]).length;
              const meta = GROUP_META[g];
              return (
                <button key={g} type="button" aria-pressed={on > 0}
                  onClick={() => onToggleMany(ls.map((l) => l.id), on === 0)}
                  className={cn("inline-flex items-center gap-1.5 h-7 pl-2 pr-2.5 rounded-full border text-[11px] font-medium transition",
                    on > 0 ? "text-white shadow-sm" : "bg-background/60 text-foreground hover:bg-accent/10 border-border")}
                  style={on > 0 ? { background: meta.color, borderColor: meta.color } : undefined}>
                  <span className="h-2 w-2 rounded-full" style={{ background: on > 0 ? "#fff" : meta.color }} />
                  {meta.label}
                  {ls.length > 1 && <span className="opacity-75">{on}/{ls.length}</span>}
                </button>
              );
            })}
          </div>

          <div className="p-1.5 max-h-64 overflow-auto">
            {groups.map(([g, ls]) => (
              <div key={g}>
                <button type="button" onClick={() => setOpen((o) => ({ ...o, [g]: !o[g] }))}
                  className="w-full flex items-center justify-between px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground">
                  <span>{GROUP_META[g].label}</span>
                  <ChevronDown className={cn("h-3 w-3 transition", open[g] ? "" : "-rotate-90")} />
                </button>
                {open[g] && ls.map((c) => {
                  const active = !!activeIds[c.id];
                  const total = c.features_count ?? 0;
                  return (
                    <div key={c.id} className={cn("flex items-center gap-1 rounded-md transition",
                      active ? "bg-accent/15" : "hover:bg-accent/10")}>
                      <button type="button" onClick={() => onToggle(c.id)} title={c.description ?? c.name}
                        className="flex-1 flex items-center gap-2.5 px-2 py-1.5 text-left min-w-0">
                        <span className="h-3 w-3 rounded-sm shrink-0 border border-border/40" style={{ background: c.color, opacity: active ? 1 : 0.35 }} />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-medium leading-tight truncate">{c.name}</div>
                          <div className="text-[10px] text-muted-foreground truncate">
                            {kindMeta(c.kind).short} · {total.toLocaleString("pt-BR")} feições
                            {c.last_sync_at ? ` · ${new Date(c.last_sync_at).toLocaleDateString("pt-BR")}` : ""}
                          </div>
                        </div>
                        {active ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
                      </button>
                      <button type="button" onClick={() => onZoom(c)} title="Aproximar da camada" disabled={!c.extent}
                        className="p-1.5 mr-1 rounded-md hover:bg-accent/30 text-muted-foreground hover:text-foreground transition disabled:opacity-30">
                        <Crosshair className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
