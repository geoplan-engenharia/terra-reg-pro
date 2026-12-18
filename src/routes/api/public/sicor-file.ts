import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

// GET /api/public/sicor-file?f=<arquivo> — repassa (sem processar) um arquivo público do
// SICOR/Banco Central para o navegador do super admin, que descompacta e filtra por UF.
// O site do BCB não libera leitura direta pelo navegador (CORS), por isso a passagem aqui.
// Só arquivos da pasta pública do SICOR e só para super admin.
const BASE = "https://www.bcb.gov.br/htms/sicor/";
const FILE_RE = /^(DadosBrutos\/)?[A-Za-z0-9_]{1,80}\.(gz|csv)$/;

export const Route = createFileRoute("/api/public/sicor-file")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        if (!token) return Response.json({ error: "Não autenticado" }, { status: 401 });
        const user = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: claims } = await user.auth.getClaims(token);
        if (!claims?.claims?.sub) return Response.json({ error: "Não autenticado" }, { status: 401 });
        const { data: isAdmin } = await user.rpc("is_super_admin");
        if (!isAdmin) return Response.json({ error: "Apenas super admin" }, { status: 403 });

        const f = new URL(request.url).searchParams.get("f") ?? "";
        if (!FILE_RE.test(f)) return Response.json({ error: "Arquivo inválido" }, { status: 400 });
        let upstream: Response;
        try {
          upstream = await fetch(BASE + f, { headers: { "User-Agent": "GeoTerra/1.0 (importacao de dados abertos)" } });
        } catch {
          return Response.json({ error: "O site do Banco Central não respondeu" }, { status: 502 });
        }
        if (!upstream.ok || !upstream.body) {
          return Response.json({ error: `Banco Central respondeu HTTP ${upstream.status}` }, { status: 502 });
        }
        return new Response(upstream.body, {
          status: 200,
          headers: {
            "Content-Type": f.endsWith(".csv") ? "text/csv; charset=windows-1252" : "application/octet-stream",
            "Cache-Control": "no-store",
            ...(upstream.headers.get("content-length") ? { "Content-Length": upstream.headers.get("content-length")! } : {}),
          },
        });
      },
    },
  },
});
