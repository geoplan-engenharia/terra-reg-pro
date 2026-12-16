import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Loader2 } from "lucide-react";
import { GeoTerraLogo, TopoContours, FontLinks } from "@/components/AppSidebar";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Entrar — GeoTerra" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => { if (session) navigate({ to: "/" }); }, [session, navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Bem-vindo de volta!");
    navigate({ to: "/" });
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1fr_1.1fr] bg-background">
      <FontLinks />
      <aside className="relative hidden overflow-hidden bg-sidebar text-sidebar-foreground lg:flex">
        <TopoContours className="pointer-events-none absolute inset-0 h-full w-full text-sidebar-primary/30" rings={16} seed={3.2} cx={60} cy={62} spread={6.5} />
        <div className="relative z-10 flex w-full flex-col justify-between p-12">
          <Link to="/landing" aria-label="GeoTerra — início" className="self-start rounded-md focus-visible:outline-sidebar-ring">
            <GeoTerraLogo tone="sidebar" />
          </Link>
          <div className="max-w-md">
            <h2 className="font-display-wide text-[34px] font-semibold leading-[1.08]">Matrícula, CAR, embargos e licenças do imóvel em uma consulta.</h2>
            <p className="mt-4 text-[15.5px] leading-relaxed text-sidebar-muted">Entre para consultar imóveis, acompanhar a carteira monitorada e emitir a ficha em PDF.</p>
          </div>
        </div>
      </aside>

      <main className="flex flex-col items-center justify-center p-6 sm:p-10">
        <Link to="/landing" aria-label="GeoTerra — início" className="mb-10 block w-full max-w-sm rounded-md lg:hidden">
          <GeoTerraLogo />
        </Link>
        <form onSubmit={submit} className="w-full max-w-sm space-y-6">
          <div>
            <h1 className="font-display text-[28px] font-semibold leading-tight">Entrar</h1>
            <p className="mt-1.5 text-[15px] text-muted-foreground">Acesse seu escritório no GeoTerra.</p>
          </div>
          <div className="space-y-4">
            <div>
              <label htmlFor="campo-e-mail" className="text-[13px] font-medium">E-mail</label>
              <input id="campo-e-mail" autoComplete="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-input bg-card px-3 text-[15px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20" />
            </div>
            <div>
              <label htmlFor="campo-senha" className="text-[13px] font-medium">Senha</label>
              <input id="campo-senha" autoComplete="current-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-input bg-card px-3 text-[15px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20" />
            </div>
          </div>
          <button type="submit" disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-foreground h-11 text-[15px] font-semibold transition hover:brightness-110 disabled:opacity-60">
            {loading && <Loader2 className="h-4 w-4 animate-spin" />} Entrar
          </button>
          <p className="text-center text-[14px] text-muted-foreground">
            Ainda não tem conta? <Link to="/signup" className="font-medium text-primary underline-offset-4 hover:underline">Cadastre seu escritório</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
