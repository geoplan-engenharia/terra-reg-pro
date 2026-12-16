import { useEffect, useRef, useState } from "react";
import { Search, Bell, LogOut, HelpCircle, Menu, X, Moon, Sun } from "lucide-react";
import { useAuth, ROLE_LABEL } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { Link, useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

const iconBtn =
  "grid h-9 w-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground";

/**
 * Busca global: leva o texto digitado para o mapa (/mapa?q=…), onde a
 * consulta é resolvida. Atalho "/" foca o campo.
 */
function GlobalSearch({ className, autoFocus, onDone }: { className?: string; autoFocus?: boolean; onDone?: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!ref.current || ref.current.offsetParent === null) return;
      e.preventDefault();
      ref.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    navigate({ to: "/mapa", search: { q: text } as never });
    onDone?.();
  };

  return (
    <form role="search" onSubmit={submit} className={cn("relative", className)}>
      <label htmlFor={autoFocus ? "busca-global-movel" : "busca-global"} className="sr-only">
        Buscar imóvel por matrícula, CAR, CCIR ou coordenada
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref}
        id={autoFocus ? "busca-global-movel" : "busca-global"}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Matrícula, CAR, CCIR ou coordenada"
        autoComplete="off"
        enterKeyHint="search"
        className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-12 text-sm placeholder:text-muted-foreground/90 transition-colors focus:border-ring focus:bg-card focus:outline-none focus:ring-3 focus:ring-ring/20"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-card px-1.5 font-mono text-[11px] leading-5 text-muted-foreground lg:block"
      >
        /
      </kbd>
    </form>
  );
}

export function AppHeader({
  title,
  subtitle,
  onOpenTutorial,
  onOpenMenu,
}: {
  title: string;
  subtitle?: string;
  onOpenTutorial?: () => void;
  onOpenMenu?: () => void;
}) {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileSearch, setMobileSearch] = useState(false);
  const { theme, toggle } = useTheme();
  const initials = (profile?.full_name ?? profile?.email ?? "?")
    .split(" ")
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const role = profile?.roles[0];

  return (
    <header className="relative flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card px-3 sm:px-5">
      {onOpenMenu && (
        <button type="button" onClick={onOpenMenu} className={cn(iconBtn, "md:hidden")} aria-label="Abrir menu">
          <Menu className="h-5 w-5" />
        </button>
      )}

      <div className="min-w-0 flex-1 md:flex-none md:w-[clamp(200px,26vw,360px)]">
        <h1 className="font-display truncate text-[17px] font-semibold leading-tight">{title}</h1>
        {subtitle && <p className="hidden truncate text-[12.5px] text-muted-foreground sm:block">{subtitle}</p>}
      </div>

      <GlobalSearch className="hidden md:block md:flex-1 md:max-w-xl md:mx-auto" />

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => setMobileSearch(true)}
          className={cn(iconBtn, "md:hidden")}
          aria-label="Buscar imóvel"
        >
          <Search className="h-[18px] w-[18px]" />
        </button>
        {onOpenTutorial && (
          <button type="button" onClick={onOpenTutorial} className={cn(iconBtn, "hidden sm:grid")} aria-label="Reabrir tutorial" title="Reabrir tutorial">
            <HelpCircle className="h-[18px] w-[18px]" />
          </button>
        )}
        <button
          type="button"
          onClick={toggle}
          className={iconBtn}
          aria-label={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
          title={theme === "dark" ? "Tema claro" : "Tema escuro"}
        >
          {theme === "dark" ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>
        <Link to="/alertas" className={cn(iconBtn, "hidden sm:grid")} aria-label="Central de alertas" title="Central de alertas">
          <Bell className="h-[18px] w-[18px]" />
        </Link>

        <div className="ml-2 flex items-center gap-2.5 border-l border-border pl-3">
          <div className="hidden text-right lg:block">
            <div className="max-w-[180px] truncate text-[13px] font-medium leading-tight">
              {profile?.full_name ?? profile?.email ?? "Usuário"}
            </div>
            <div className="max-w-[180px] truncate text-[12px] leading-tight text-muted-foreground">
              {role ? ROLE_LABEL[role] : profile?.organization_name}
            </div>
          </div>
          <div
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-secondary text-[12px] font-semibold text-secondary-foreground ring-1 ring-border"
            aria-hidden="true"
          >
            {initials}
          </div>
          <button
            type="button"
            onClick={async () => {
              await signOut();
              navigate({ to: "/login" });
            }}
            className={iconBtn}
            aria-label="Sair"
            title="Sair"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {mobileSearch && (
        <div className="absolute inset-x-0 top-0 flex h-16 items-center gap-2 bg-card px-3 md:hidden animate-in fade-in-0">
          <GlobalSearch className="flex-1" autoFocus onDone={() => setMobileSearch(false)} />
          <button type="button" onClick={() => setMobileSearch(false)} className={iconBtn} aria-label="Fechar busca">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </header>
  );
}
