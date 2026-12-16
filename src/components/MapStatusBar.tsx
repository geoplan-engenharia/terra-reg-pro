// Barra de status do mapa: coordenada sob o cursor em decimal, GMS e UTM
// SIRGAS 2000 (fuso automático), escala aproximada e zoom. Clique para copiar.
import { useEffect, useState } from "react";
import type { Map as MLMap } from "maplibre-gl";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { toDMS, toUTM } from "@/lib/intel";

export function MapStatusBar({ map }: { map: MLMap | null }) {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [zoom, setZoom] = useState(4);

  useEffect(() => {
    if (!map) return;
    let raf = 0;
    const onMove = (e: { lngLat: { lat: number; lng: number } }) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setPos({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
    };
    const onZoom = () => setZoom(map.getZoom());
    map.on("mousemove", onMove);
    map.on("zoom", onZoom);
    onZoom();
    return () => { cancelAnimationFrame(raf); map.off("mousemove", onMove); map.off("zoom", onZoom); };
  }, [map]);

  const lat = pos?.lat ?? map?.getCenter().lat ?? 0;
  const lng = pos?.lng ?? map?.getCenter().lng ?? 0;
  const utm = toUTM(lat, lng);
  // escala 1:N aproximada (96 dpi)
  const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const scale = Math.round((mpp * 96) / 0.0254 / 100) * 100;
  const text = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

  return (
    <div className="absolute bottom-0 inset-x-0 z-[998] pointer-events-none">
      <div className="pointer-events-auto mx-auto w-fit max-w-[calc(100%-1rem)] mb-1.5 rounded-md border border-border bg-card/90 backdrop-blur px-2.5 py-1 flex items-center gap-3 text-[10.5px] tabular-nums text-muted-foreground overflow-x-auto whitespace-nowrap shadow-sm">
        <span>Escala <b className="text-foreground font-medium">1:{scale.toLocaleString("pt-BR")}</b></span>
        <span className="hidden sm:inline">UTM <b className="text-foreground font-medium">{utm.zone}{utm.hemi} E {Math.round(utm.E).toLocaleString("pt-BR")} N {Math.round(utm.N).toLocaleString("pt-BR")}</b></span>
        <span className="hidden md:inline">GMS <b className="text-foreground font-medium">{toDMS(lat, "N", "S")} {toDMS(lng, "L", "O")}</b></span>
        <button className="inline-flex items-center gap-1 hover:text-foreground" title="Copiar coordenada"
          onClick={async () => { await navigator.clipboard.writeText(text); toast.success("Coordenada copiada."); }}>
          <b className="text-foreground font-medium">{text}</b><Copy className="h-3 w-3" />
        </button>
        <span className="hidden lg:inline text-[10px]">SIRGAS 2000</span>
      </div>
    </div>
  );
}
