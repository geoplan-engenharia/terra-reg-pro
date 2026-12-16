import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import {
  ShieldCheck,
  LayoutDashboard,
  Building2,
  Users,
  Tag,
  DollarSign,
  Bug,
  Database,
  Plug,
  ArrowLeft,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { GeoTerraMark, FontLinks } from "./AppSidebar";

const items: ReadonlyArray<{ to: string; icon: typeof LayoutDashboard; label: string; exact?: boolean }> = [
  { to: "/admin", icon: LayoutDashboard, label: "Dashboard", exact: true },
  { to: "/admin/organizacoes", icon: Building2, label: "Organizações" },
  { to: "/admin/usuarios", icon: Users, label: "Usuários" },
  { to: "/admin/planos", icon: Tag, label: "Planos" },
  { to: "/admin/fontes-dados", icon: Database, label: "Fontes de Dados" },
  { to: "/admin/integracoes", icon: Plug, label: "Integrações" },
  { to: "/admin/financeiro", icon: DollarSign, label: "Financeiro" },
  { to: "/admin/bugs", icon: Bug, label: "Bugs / Suporte" },
];

export function AdminLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { session, loading, isSuperAdmin, profile } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!loading && !session) navigate({ to: "/login" });
    else if (!loading && session && profile && !isSuperAdmin) navigate({ to: "/" });
  }, [loading, session, isSuperAdmin, profile, navigate]);

  if (loading || !session || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span className="text-xs">Carregando…</span>
        </div>
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-md text-center space-y-3">
          <ShieldCheck className="h-10 w-10 mx-auto text-destructive" />
          <h1 className="text-xl font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">
            Esta área é exclusiva para super administradores da plataforma.
          </p>
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
            <ArrowLeft className="h-4 w-4" /> Voltar para o app
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <FontLinks />
      <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="flex h-16 items-center gap-2.5 px-5 border-b border-sidebar-border">
          <span className="grid h-9 w-9 place-items-center rounded-[9px] bg-sidebar-accent text-sidebar-primary">
            <GeoTerraMark className="h-6 w-6" />
          </span>
          <div className="leading-tight">
            <div className="font-display-wide text-[15px] font-semibold">GeoTerra</div>
            <div className="text-[12px] text-sidebar-muted">Painel da plataforma</div>
          </div>
        </div>
        <nav aria-label="Administração" className="flex-1 px-3 py-4 space-y-0.5">
          {items.map((it) => {
            const active = it.exact ? pathname === it.to : pathname.startsWith(it.to);
            const Icon = it.icon;
            return (
              <Link
                key={it.to}
                to={it.to as never}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] transition-colors focus-visible:outline-sidebar-ring",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                    : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute -left-[3px] top-1/2 h-[7px] w-[7px] -translate-y-1/2 rotate-45 bg-sidebar-primary",
                    active ? "opacity-100" : "opacity-0"
                  )}
                />
                <Icon className={cn("h-4 w-4", active ? "text-sidebar-primary" : "text-sidebar-muted")} />
                {it.label}
              </Link>
            );
          })}
          <Link
            to="/"
            className="mt-4 flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] text-sidebar-foreground/85 hover:bg-sidebar-accent/60 focus-visible:outline-sidebar-ring"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao app
          </Link>
        </nav>
        <div className="border-t border-sidebar-border px-4 py-3">
          <div className="inline-flex items-center gap-1.5 text-[13px] font-medium text-sidebar-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-sidebar-primary" /> Super admin
          </div>
          <div className="mt-0.5 truncate text-[12px] text-sidebar-muted">{profile.email}</div>
        </div>
      </aside>
      <div className="flex flex-1 flex-col min-w-0">
        <header className="h-16 shrink-0 border-b border-border bg-card px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display truncate text-[17px] font-semibold leading-tight">{title}</h1>
            {subtitle && <p className="truncate text-[12.5px] text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-[12px] font-medium text-destructive">
              Modo plataforma
            </span>
            <Link to="/" className="md:hidden text-[12.5px] font-medium text-primary hover:underline">
              Voltar ao app
            </Link>
          </div>
        </header>
        <nav aria-label="Administração" className="md:hidden flex gap-1 overflow-x-auto border-b border-border bg-card px-3 py-2">
          {items.map((it) => {
            const active = it.exact ? pathname === it.to : pathname.startsWith(it.to);
            return (
              <Link
                key={it.to}
                to={it.to as never}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-md px-3 py-1.5 text-[13px]",
                  active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60"
                )}
              >
                {it.label}
              </Link>
            );
          })}
        </nav>
        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
