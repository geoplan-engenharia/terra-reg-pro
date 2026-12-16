import { useEffect, useMemo } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Map,
  Eye,
  FileCheck2,
  Users,
  Bell,
  UserCog,
  History,
  Sliders,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { useUnifiedAlerts } from "@/lib/queries";

/* ------------------------------------------------------------------ */
/* Fontes da identidade (React 19 eleva e deduplica o <link> no <head>) */
/* ------------------------------------------------------------------ */
const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..800&family=IBM+Plex+Mono:wght@400;500&display=swap";

export function FontLinks() {
  return <link rel="stylesheet" href={FONTS_HREF} precedence="default" />;
}

/* ------------------------------------------------------------------ */
/* Identidade: marca e curvas de nível (reutilizadas por outras telas) */
/* ------------------------------------------------------------------ */

/** Marca GeoTerra: parcela com marcos de vértice e o ponto consultado. */
export function GeoTerraMark({ className }: { className?: string }) {
  const vertices: [number, number][] = [
    [6.5, 10],
    [18.5, 5.5],
    [26.5, 12.5],
    [23, 25.5],
    [9, 23.5],
  ];
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <polygon
        points={vertices.map((v) => v.join(",")).join(" ")}
        fill="currentColor"
        fillOpacity={0.16}
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      {vertices.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x - 1.9} y={y - 1.9} width={3.8} height={3.8} fill="currentColor" />
      ))}
      <circle cx={16.5} cy={15.5} r={2.6} fill="var(--color-ocre)" />
    </svg>
  );
}

/** Marca + nome, usada no app e nas páginas públicas. */
export function GeoTerraLogo({ tone = "default", className }: { tone?: "default" | "sidebar"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "grid h-9 w-9 place-items-center rounded-[9px]",
          tone === "sidebar" ? "bg-sidebar-accent text-sidebar-primary" : "bg-primary text-primary-foreground",
        )}
      >
        <GeoTerraMark className="h-6 w-6" />
      </span>
      <span className="font-display-wide text-[17px] font-semibold leading-none">GeoTerra</span>
    </span>
  );
}

/**
 * Curvas de nível geradas (determinísticas). Decoração de fundo,
 * sempre com aria-hidden.
 */
export function TopoContours({
  className,
  rings = 9,
  seed = 1,
  cx = 50,
  cy = 50,
  spread = 6,
}: {
  className?: string;
  rings?: number;
  seed?: number;
  cx?: number;
  cy?: number;
  spread?: number;
}) {
  const paths = useMemo(() => {
    const out: string[] = [];
    for (let r = 1; r <= rings; r++) {
      const R = r * spread;
      const pts: string[] = [];
      const steps = 72;
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const k =
          1 +
          0.16 * Math.sin(3 * t + seed + r * 0.18) +
          0.08 * Math.sin(5 * t + seed * 2.1 - r * 0.11) +
          0.04 * Math.cos(7 * t + seed * 0.7);
        const x = cx + Math.cos(t) * R * k * 1.25;
        const y = cy + Math.sin(t) * R * k * 0.85;
        pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
      }
      out.push(pts.join(" ") + "Z");
    }
    return out;
  }, [rings, seed, cx, cy, spread]);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true" focusable="false">
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={i % 4 === 3 ? 0.35 : 0.18}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Navegação                                                           */
/* ------------------------------------------------------------------ */

type NavItem = { to: string; icon: typeof Map; label: string; badge?: "alertas" };
type NavGroup = { label: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  { label: "Consulta", items: [{ to: "/mapa", icon: Map, label: "Mapa" }] },
  {
    label: "Carteira",
    items: [
      { to: "/clientes", icon: Users, label: "Clientes" },
      { to: "/monitoramento", icon: Eye, label: "Monitoramento" },
      { to: "/alertas", icon: Bell, label: "Alertas", badge: "alertas" },
      { to: "/licencas", icon: FileCheck2, label: "Licenças" },
    ],
  },
  {
    label: "Inteligência",
    items: [
      { to: "/regras-diagnostico", icon: Sliders, label: "Regras de diagnóstico" },
      { to: "/historico", icon: History, label: "Histórico" },
    ],
  },
];

function NavLink({
  item,
  active,
  count,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  count?: number;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to as never}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] transition-colors",
        "focus-visible:outline-sidebar-ring",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      {/* marco de vértice indica a página atual */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute -left-[3px] top-1/2 h-[7px] w-[7px] -translate-y-1/2 rotate-45 bg-sidebar-primary transition-opacity",
          active ? "opacity-100" : "opacity-0",
        )}
      />
      <Icon className={cn("h-4 w-4 shrink-0", active ? "text-sidebar-primary" : "text-sidebar-muted group-hover:text-sidebar-foreground")} />
      <span className="truncate">{item.label}</span>
      {typeof count === "number" && count > 0 && (
        <span
          className="num ml-auto min-w-5 rounded-full bg-sidebar-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-sidebar-primary-foreground"
          aria-label={`${count} alertas novos`}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

function SidebarContents({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const { isAdmin, isSuperAdmin, profile } = useAuth();
  const unified = useUnifiedAlerts();
  const novos = (unified.data ?? []).filter((a) => a.status === "novo").length;

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

  const contaItems: NavItem[] = [
    { to: "/configuracoes", icon: Settings, label: "Configurações" },
    ...(isAdmin ? [{ to: "/membros", icon: UserCog, label: "Membros" }] : []),
  ];

  return (
    <>
      <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto px-3 py-4">
        <NavLink
          item={{ to: "/", icon: LayoutDashboard, label: "Visão geral" }}
          active={isActive("/")}
          onNavigate={onNavigate}
        />
        {[...GROUPS, { label: "Conta", items: contaItems }].map((g) => (
          <div key={g.label} className="mt-5" role="group" aria-labelledby={`nav-${g.label}`}>
            <div id={`nav-${g.label}`} className="px-3 pb-1.5 text-[12px] font-medium text-sidebar-muted">
              {g.label}
            </div>
            <div className="space-y-0.5">
              {g.items.map((it) => (
                <NavLink
                  key={it.to}
                  item={it}
                  active={isActive(it.to)}
                  count={it.badge === "alertas" ? novos : undefined}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
        {isSuperAdmin && (
          <div className="mt-5 border-t border-sidebar-border pt-4">
            <Link
              to="/admin"
              onClick={onNavigate}
              aria-current={pathname.startsWith("/admin") ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md border border-dashed px-3 text-[13.5px] transition-colors",
                pathname.startsWith("/admin")
                  ? "border-sidebar-primary/60 bg-sidebar-accent text-sidebar-accent-foreground"
                  : "border-sidebar-border text-sidebar-foreground/85 hover:bg-sidebar-accent/60",
              )}
            >
              <ShieldCheck className="h-4 w-4 text-sidebar-primary" />
              Admin da plataforma
            </Link>
          </div>
        )}
      </nav>
      <div className="border-t border-sidebar-border px-4 py-3">
        <div className="text-[13px] font-medium text-sidebar-foreground truncate">
          {profile?.organization_name ?? "Organização"}
        </div>
        <div className="mt-0.5 truncate text-[12px] text-sidebar-muted">{profile?.full_name ?? profile?.email}</div>
      </div>
    </>
  );
}

export function AppSidebar() {
  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <FontLinks />
      <div className="flex h-16 items-center px-5 border-b border-sidebar-border">
        <Link to="/" aria-label="GeoTerra — visão geral" className="rounded-md">
          <GeoTerraLogo tone="sidebar" />
        </Link>
      </div>
      <SidebarContents />
    </aside>
  );
}

/** Gaveta de navegação para telas pequenas. */
export function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[3000] md:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
      <button
        type="button"
        aria-label="Fechar menu"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/50 animate-in fade-in-0"
      />
      <div className="absolute inset-y-0 left-0 flex w-[84%] max-w-[300px] flex-col bg-sidebar text-sidebar-foreground shadow-panel animate-in slide-in-from-left duration-200">
        <div className="flex h-16 items-center justify-between px-5 border-b border-sidebar-border">
          <GeoTerraLogo tone="sidebar" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            className="grid h-9 w-9 place-items-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <SidebarContents onNavigate={onClose} />
      </div>
    </div>
  );
}
