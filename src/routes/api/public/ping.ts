import { createFileRoute } from "@tanstack/react-router";

// GET /api/public/ping — verificação simples de que o servidor da aplicação responde.
export const Route = createFileRoute("/api/public/ping")({
  server: {
    handlers: {
      GET: async () => Response.json({ ok: true, at: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } }),
    },
  },
});
