import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { Search, FileText, BellRing, Mail, Check, Compass, Building2, Landmark } from "lucide-react";
import { cn } from "@/lib/utils";
import { GeoTerraLogo, TopoContours, FontLinks } from "@/components/AppSidebar";

export const Route = createFileRoute("/landing")({
  head: () => ({
    meta: [
      { title: "GeoTerra — Consulta e monitoramento de imóveis rurais" },
      {
        name: "description",
        content:
          "Busque o imóvel rural por matrícula, CAR, CCIR ou coordenada. Veja a matrícula dele e dos confrontantes e o cruzamento com embargos IBAMA, PRODES/DETER, UCs, terras indígenas, crédito rural e outorgas. Ficha em PDF e monitoramento com alertas.",
      },
      { property: "og:title", content: "GeoTerra — Consulta e monitoramento de imóveis rurais" },
      {
        property: "og:description",
        content: "Matrícula, CAR, embargos, desmatamento e licenças do imóvel rural em uma consulta só.",
      },
    ],
  }),
  component: Landing,
});

function Landing() {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/" />;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <FontLinks />
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <PatternDefs />
      </svg>
      <SiteHeader />
      <main>
        <Hero />
        <Fluxo />
        <Cruzamentos />
        <FichaMonitoramento />
        <ParaQuem />
        <ChamadaFinal />
      </main>
      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/landing" aria-label="GeoTerra — início" className="rounded-md">
          <GeoTerraLogo />
        </Link>
        <nav aria-label="Seções" className="hidden items-center gap-7 text-[14px] md:flex">
          <a href="#como-funciona" className="text-muted-foreground transition-colors hover:text-foreground">Como funciona</a>
          <a href="#cruzamentos" className="text-muted-foreground transition-colors hover:text-foreground">Cruzamentos</a>
          <a href="#para-quem" className="text-muted-foreground transition-colors hover:text-foreground">Para quem</a>
          <Link to="/precos" className="text-muted-foreground transition-colors hover:text-foreground">Preços</Link>
        </nav>
        <div className="flex items-center gap-1.5">
          <Link to="/login" className="inline-flex h-9 items-center rounded-lg px-3.5 text-[14px] font-medium hover:bg-accent">
            Entrar
          </Link>
          <Link
            to="/signup"
            className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition hover:brightness-110"
          >
            Criar conta
          </Link>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */

const MODOS = [
  { key: "matricula", label: "Matrícula", placeholder: "Número da matrícula e município do cartório" },
  { key: "car", label: "CAR", placeholder: "Ex.: MT-5107925-0A1B2C3D…" },
  { key: "ccir", label: "CCIR", placeholder: "Código do imóvel no SNCR" },
  { key: "coord", label: "Coordenada", placeholder: "Ex.: -12.5432, -55.7211" },
] as const;

function Hero() {
  const navigate = useNavigate();
  const [modo, setModo] = useState<(typeof MODOS)[number]["key"]>("matricula");
  const [q, setQ] = useState("");
  const atual = MODOS.find((m) => m.key === modo)!;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    navigate({ to: "/mapa", search: { q: text } as never });
  };

  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="pointer-events-none absolute inset-0 bg-grid-carta opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-16 pt-14 sm:px-8 md:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:pb-24">
        <div className="max-w-[40rem]">
          <h1 className="font-display-wide text-[clamp(2.3rem,4.4vw,3.7rem)] font-semibold leading-[1.03]">
            Tudo o que pesa sobre um imóvel rural, em uma consulta.
          </h1>
          <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-muted-foreground">
            Digite a matrícula, o CAR, o CCIR ou uma coordenada. O GeoTerra localiza o imóvel, traz a matrícula dele e dos
            confrontantes e cruza o perímetro com embargos, desmatamento, áreas protegidas, crédito rural e outorgas de água.
          </p>

          <form onSubmit={submit} className="mt-8 rounded-2xl border border-border bg-card p-2 shadow-panel" role="search">
            <div role="radiogroup" aria-label="Buscar por" className="flex gap-1 overflow-x-auto p-1">
              {MODOS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={modo === m.key}
                  onClick={() => setModo(m.key)}
                  className={cn(
                    "shrink-0 rounded-md px-3 py-1.5 text-[13.5px] font-medium transition-colors",
                    modo === m.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2 p-1 sm:flex-row">
              <label htmlFor="hero-busca" className="sr-only">
                {`Buscar por ${atual.label}`}
              </label>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="hero-busca"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={atual.placeholder}
                  autoComplete="off"
                  className={cn(
                    "h-12 w-full rounded-lg border border-input bg-background pl-10 pr-3 text-[15px] placeholder:text-muted-foreground/90 focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20",
                    (modo === "car" || modo === "coord" || modo === "ccir") && "font-mono text-[14px]",
                  )}
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition hover:brightness-110"
              >
                Consultar
              </button>
            </div>
          </form>
          <p className="mt-3 text-[13px] text-muted-foreground">
            O resultado abre no mapa depois que você entra na conta.{" "}
            <Link to="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
              Criar conta
            </Link>
          </p>
        </div>

        <ParcelaExemplo />
      </div>
    </section>
  );
}

/* Padrões de preenchimento compartilhados (legenda e diagrama) */
function PatternDefs() {
  return (
    <defs>
      <pattern id="pt-embargo" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--color-destructive)" fillOpacity="0.08" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-destructive)" strokeWidth="2" />
      </pattern>
      <pattern id="pt-desmate" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="var(--color-warning)" fillOpacity="0.12" />
        <circle cx="3" cy="3" r="1.2" fill="var(--color-warning)" />
      </pattern>
      <pattern id="pt-uc" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="8" height="8" fill="var(--color-success)" fillOpacity="0.08" />
        <line x1="0" y1="0" x2="0" y2="8" stroke="var(--color-success)" strokeWidth="1" />
      </pattern>
      <pattern id="pt-ti" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="var(--color-ocre)" fillOpacity="0.14" />
        <path d="M0 4h8M4 0v8" stroke="var(--color-ocre)" strokeWidth="0.9" />
      </pattern>
    </defs>
  );
}

const RESULTADOS = [
  { camada: "Embargos IBAMA", resultado: "Sem sobreposição", tom: "ok" },
  { camada: "Desmatamento PRODES/DETER", resultado: "2,3 ha detectados em 2024", tom: "alerta" },
  { camada: "Unidades de conservação", resultado: "Fora de UC", tom: "ok" },
  { camada: "Terras indígenas", resultado: "Fora de terra indígena", tom: "ok" },
  { camada: "Crédito rural", resultado: "2 operações na gleba", tom: "info" },
  { camada: "Outorgas de água", resultado: "1 outorga no córrego", tom: "info" },
] as const;

function ParcelaExemplo() {
  const principal: [number, number][] = [
    [150, 132],
    [222, 118],
    [352, 128],
    [330, 276],
    [196, 302],
    [138, 290],
  ];
  const pts = principal.map((p) => p.join(",")).join(" ");
  return (
    <figure className="relative self-start overflow-hidden rounded-[14px] border border-border bg-card shadow-panel" aria-labelledby="exemplo-legenda">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <span className="text-[13px] font-medium">Fazenda exemplo, Sorriso/MT</span>
        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11.5px] text-muted-foreground">Exemplo ilustrativo</span>
      </div>
      <div className="relative">
        <TopoContours className="absolute inset-0 h-full w-full text-ocre/70" rings={11} seed={2.3} cx={62} cy={58} spread={6.5} />
        <svg viewBox="0 0 480 330" className="relative block h-auto w-full" role="img" aria-label="Diagrama do imóvel com confrontantes, área embargada vizinha, desmatamento detectado e córrego">
          {/* confrontantes */}
          <g fill="var(--color-card)" fillOpacity="0.55" stroke="var(--color-muted-foreground)" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="4 3">
            <polygon points="34,36 206,24 222,118 150,132 54,140" />
            <polygon points="206,24 392,46 352,128 222,118" />
            <polygon points="352,128 456,148 446,312 330,276" />
            <polygon points="54,140 150,132 138,290 26,300" />
          </g>
          <g className="font-mono" fontSize="10.5" fill="var(--color-muted-foreground)">
            <text x="96" y="84">Mat. 8.214</text>
            <text x="268" y="80">Mat. 11.907</text>
            <text x="384" y="270">Mat. 3.360</text>
            <text x="58" y="222">Mat. 9.051</text>
          </g>
          {/* embargo vizinho */}
          <polygon points="384,170 436,176 430,236 390,226" fill="url(#pt-embargo)" stroke="var(--color-destructive)" strokeWidth="1.2" />
          {/* córrego */}
          <path d="M476,86 C410,128 318,158 282,214 C258,252 252,290 246,330" fill="none" stroke="var(--color-info)" strokeWidth="2" strokeLinecap="round" />
          {/* imóvel consultado */}
          <polygon points={pts} fill="var(--color-primary)" fillOpacity="0.1" className="reveal-seq" style={{ animationDelay: "1.4s" }} />
          <polygon points={pts} pathLength={1} fill="none" stroke="var(--color-primary)" strokeWidth="2.4" strokeLinejoin="round" className="trace-draw" />
          {/* desmatamento detectado */}
          <polygon points="268,196 304,190 300,232 264,238" fill="url(#pt-desmate)" stroke="var(--color-warning)" strokeWidth="1.2" className="reveal-seq" style={{ animationDelay: "1.7s" }} />
          {/* marcos de vértice */}
          <g fill="var(--color-card)" stroke="var(--color-primary)" strokeWidth="1.6">
            {principal.map(([x, y], i) => (
              <rect key={i} x={x - 3.5} y={y - 3.5} width="7" height="7" className="reveal-seq" style={{ animationDelay: `${0.35 + i * 0.22}s` }} />
            ))}
          </g>
          <circle cx="222" cy="214" r="5.5" fill="var(--color-ocre)" stroke="var(--color-card)" strokeWidth="2" />
        </svg>
      </div>
      <figcaption id="exemplo-legenda" className="border-t border-border">
        <span className="sr-only">Resultado do cruzamento para o imóvel de exemplo (dados fictícios):</span>
        <ul className="grid gap-px bg-border sm:grid-cols-2">
          {RESULTADOS.map((r, i) => (
            <li
              key={r.camada}
              className="reveal-seq flex items-start gap-2.5 bg-card px-4 py-2.5"
              style={{ animationDelay: `${1.9 + i * 0.12}s` }}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-[5px] h-2 w-2 shrink-0 rotate-45",
                  r.tom === "ok" ? "bg-success" : r.tom === "alerta" ? "bg-warning" : "bg-info",
                )}
              />
              <span className="min-w-0">
                <span className="block text-[12px] text-muted-foreground">{r.camada}</span>
                <span className={cn("block text-[13.5px] font-medium", r.tom === "alerta" && "text-warning")}>{r.resultado}</span>
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */

function SectionHead({ id, title, children }: { id?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-2xl">
      <h2 id={id} className="font-display text-[clamp(1.75rem,2.8vw,2.45rem)] font-semibold leading-[1.1]">
        {title}
      </h2>
      {children && <p className="mt-4 text-[16.5px] leading-relaxed text-muted-foreground">{children}</p>}
    </div>
  );
}

const PASSOS = [
  {
    titulo: "Localize o imóvel",
    texto: "Por matrícula, código do CAR, CCIR ou coordenada. O perímetro aparece no mapa junto com os imóveis vizinhos.",
  },
  {
    titulo: "Leia a matrícula e os confrontantes",
    texto: "Veja a matrícula do imóvel e a de cada confrontante, com a situação no CAR, no SIGEF e no SNCI.",
  },
  {
    titulo: "Confira os cruzamentos",
    texto: "O perímetro é cruzado automaticamente com as bases ambientais, fundiárias, de crédito e de água.",
  },
  {
    titulo: "Entregue e acompanhe",
    texto: "Gere a ficha do imóvel em PDF e ligue o monitoramento para receber alertas quando algo mudar.",
  },
];

function Fluxo() {
  return (
    <section id="como-funciona" aria-labelledby="como-funciona-titulo" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8 md:py-24">
      <SectionHead id="como-funciona-titulo" title="Da busca à ficha, sem abrir dez sites">
        Hoje a análise de um imóvel passa por portais diferentes, cada um com seu formato. No GeoTerra a sequência é uma só.
      </SectionHead>
      <ol className="mt-12 grid gap-px overflow-hidden rounded-[14px] border border-border bg-border md:grid-cols-2 lg:grid-cols-4">
        {PASSOS.map((p, i) => (
          <li key={p.titulo} className="bg-card p-6">
            <span className="font-display-wide num text-[13px] font-semibold text-primary">Passo {i + 1}</span>
            <h3 className="mt-3 text-[17px] font-semibold leading-snug">{p.titulo}</h3>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{p.texto}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */

type SwatchKind = "embargo" | "desmate" | "uc" | "ti" | "credito" | "agua" | "cadastro";

function Swatch({ kind }: { kind: SwatchKind }) {
  return (
    <svg viewBox="0 0 28 20" className="h-5 w-7 shrink-0" aria-hidden="true">
      {kind === "embargo" && <rect x="1" y="1" width="26" height="18" rx="2" fill="url(#pt-embargo)" stroke="var(--color-destructive)" />}
      {kind === "desmate" && <rect x="1" y="1" width="26" height="18" rx="2" fill="url(#pt-desmate)" stroke="var(--color-warning)" />}
      {kind === "uc" && <rect x="1" y="1" width="26" height="18" rx="2" fill="url(#pt-uc)" stroke="var(--color-success)" />}
      {kind === "ti" && <rect x="1" y="1" width="26" height="18" rx="2" fill="url(#pt-ti)" stroke="var(--color-ocre)" />}
      {kind === "credito" && (
        <rect x="1.5" y="1.5" width="25" height="17" rx="2" fill="var(--color-info)" fillOpacity="0.1" stroke="var(--color-info)" strokeDasharray="3 2" />
      )}
      {kind === "agua" && <path d="M1 14 C8 4, 14 18, 27 6" fill="none" stroke="var(--color-info)" strokeWidth="2.2" strokeLinecap="round" />}
      {kind === "cadastro" && (
        <>
          <polygon points="3,4 22,2 26,16 6,18" fill="var(--color-primary)" fillOpacity="0.1" stroke="var(--color-primary)" strokeWidth="1.4" />
          <rect x="1.5" y="2.5" width="3" height="3" fill="var(--color-primary)" />
          <rect x="24.5" y="14.5" width="3" height="3" fill="var(--color-primary)" />
        </>
      )}
    </svg>
  );
}

const CAMADAS: { kind: SwatchKind; nome: string; fonte: string; mostra: string }[] = [
  { kind: "cadastro", nome: "CAR, SIGEF e SNCI", fonte: "SICAR e INCRA", mostra: "Situação cadastral, certificação e os imóveis que fazem divisa." },
  { kind: "embargo", nome: "Embargos ambientais", fonte: "IBAMA", mostra: "Áreas embargadas que se sobrepõem ao perímetro ou estão no entorno." },
  { kind: "desmate", nome: "Desmatamento", fonte: "PRODES e DETER (INPE)", mostra: "Supressão de vegetação detectada dentro do imóvel, por ano." },
  { kind: "uc", nome: "Unidades de conservação", fonte: "Cadastro nacional de UCs", mostra: "Sobreposição com UCs e distância até a mais próxima." },
  { kind: "ti", nome: "Terras indígenas", fonte: "FUNAI", mostra: "Sobreposição com terras indígenas e proximidade." },
  { kind: "credito", nome: "Crédito rural", fonte: "Dados públicos do Banco Central", mostra: "Glebas com operações de crédito rural que coincidem com o imóvel." },
  { kind: "agua", nome: "Outorgas de água", fonte: "ANA e órgãos estaduais", mostra: "Outorgas de uso de recursos hídricos no imóvel e nos cursos d'água." },
];

function Cruzamentos() {
  return (
    <section id="cruzamentos" aria-labelledby="cruzamentos-titulo" className="scroll-mt-20 border-y border-border bg-card">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 md:py-24 lg:grid-cols-[0.8fr_1.2fr]">
        <SectionHead id="cruzamentos-titulo" title="O que entra no cruzamento">
          Cada camada é lida sobre o perímetro do imóvel, não sobre o município. A legenda abaixo é a mesma que você vê no mapa e na ficha.
        </SectionHead>
        <div className="overflow-hidden rounded-[14px] border border-border">
          <table className="w-full text-left">
            <caption className="sr-only">Bases cruzadas com o perímetro do imóvel</caption>
            <thead className="bg-secondary/60 text-[12.5px] text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Camada</th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">O que aparece</th>
              </tr>
            </thead>
            <tbody>
              {CAMADAS.map((c) => (
                <tr key={c.nome} className="border-t border-border align-top">
                  <th scope="row" className="px-4 py-3.5 font-normal">
                    <span className="flex items-start gap-3">
                      <Swatch kind={c.kind} />
                      <span>
                        <span className="block text-[14.5px] font-semibold">{c.nome}</span>
                        <span className="block text-[12.5px] text-muted-foreground">{c.fonte}</span>
                        <span className="mt-1 block text-[13.5px] text-muted-foreground md:hidden">{c.mostra}</span>
                      </span>
                    </span>
                  </th>
                  <td className="hidden px-4 py-3.5 text-[14px] leading-relaxed text-muted-foreground md:table-cell">{c.mostra}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function FichaMonitoramento() {
  return (
    <section aria-label="Ficha do imóvel e monitoramento" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 md:py-24">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Ficha */}
        <article className="flex flex-col rounded-[14px] border border-border bg-card p-6 sm:p-8">
          <FileText className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display mt-4 text-[24px] font-semibold leading-tight">Ficha do imóvel em PDF</h2>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Um documento para anexar ao processo, ao laudo ou à proposta de crédito: dados cadastrais, matrícula, confrontantes,
            mapa do perímetro e o resultado de cada cruzamento.
          </p>
          <div className="mt-8 flex-1 rounded-lg border border-border bg-background p-4" aria-hidden="true">
            <div className="mx-auto max-w-[320px] rounded-md border border-border bg-card p-4 shadow-card">
              <div className="flex items-center justify-between">
                <div className="h-2.5 w-24 rounded bg-foreground/80" />
                <div className="h-2 w-10 rounded bg-muted-foreground/40" />
              </div>
              <div className="mt-3 grid grid-cols-[1fr_88px] gap-3">
                <div className="space-y-1.5">
                  {[90, 70, 80, 55, 75].map((w, i) => (
                    <div key={i} className="h-1.5 rounded bg-muted-foreground/25" style={{ width: `${w}%` }} />
                  ))}
                </div>
                <div className="relative h-16 overflow-hidden rounded border border-border bg-background">
                  <svg viewBox="0 0 88 64" className="h-full w-full">
                    <polygon points="20,14 52,8 72,24 62,54 26,52" fill="var(--color-primary)" fillOpacity="0.15" stroke="var(--color-primary)" strokeWidth="1.5" />
                  </svg>
                </div>
              </div>
              <div className="mt-4 space-y-1.5">
                {["bg-success", "bg-warning", "bg-success", "bg-info"].map((c, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className={cn("h-1.5 w-1.5 rotate-45", c)} />
                    <div className="h-1.5 flex-1 rounded bg-muted-foreground/20" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </article>

        {/* Monitoramento */}
        <article className="flex flex-col rounded-[14px] border border-border bg-card p-6 sm:p-8">
          <BellRing className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display mt-4 text-[24px] font-semibold leading-tight">Monitoramento com alertas</h2>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Ligue o monitoramento nos imóveis da carteira. Quando surge um novo embargo, um alerta de desmatamento ou uma licença
            entra na janela de vencimento, o alerta chega com a gravidade e o imóvel afetado.
          </p>
          <ul className="mt-8 flex-1 space-y-2" aria-label="Exemplos de alertas (ilustrativos)">
            {[
              { t: "Novo alerta DETER dentro do perímetro", s: "Gravidade alta", c: "bg-destructive" },
              { t: "Licença de operação vence em 30 dias", s: "Gravidade alta", c: "bg-destructive" },
              { t: "Situação do CAR alterada para pendente", s: "Gravidade média", c: "bg-warning" },
              { t: "Licença de instalação vence em 180 dias", s: "Gravidade baixa", c: "bg-info" },
            ].map((a) => (
              <li key={a.t} className="flex items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
                <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rotate-45", a.c)} />
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{a.t}</span>
                <span className="hidden shrink-0 text-[12.5px] text-muted-foreground sm:block">{a.s}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12.5px] text-muted-foreground">Exemplos ilustrativos.</p>
        </article>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const PUBLICOS = [
  {
    Icon: Compass,
    titulo: "Engenharia e topografia",
    texto: "Confira o perímetro, os vértices e os confrontantes antes de ir a campo e leve a ficha para o laudo ou o georreferenciamento.",
    itens: ["Matrícula dos confrontantes", "Situação no SIGEF e no CAR", "Exportação da ficha em PDF"],
  },
  {
    Icon: Building2,
    titulo: "Escritórios de regularização",
    texto: "Organize clientes, imóveis e licenças num só lugar e saiba com antecedência o que vence e o que mudou.",
    itens: ["Carteira por cliente", "Licenças com avisos a 180, 90 e 30 dias", "Histórico de consultas da equipe"],
  },
  {
    Icon: Landmark,
    titulo: "Bancos e cooperativas de crédito",
    texto: "Faça a checagem socioambiental da gleba antes de aprovar e acompanhe a garantia durante o contrato.",
    itens: ["Embargos, desmatamento, UCs e TIs", "Crédito rural já registrado na gleba", "Monitoramento contínuo da carteira"],
  },
];

function ParaQuem() {
  return (
    <section id="para-quem" aria-labelledby="para-quem-titulo" className="scroll-mt-20 border-t border-border bg-card">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 md:py-24">
        <SectionHead id="para-quem-titulo" title="Feito para quem responde pelo imóvel" />
        <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
          {PUBLICOS.map((p) => (
            <div key={p.titulo} className="border-t-2 border-primary pt-5">
              <p.Icon className="h-5 w-5 text-primary" aria-hidden="true" />
              <h3 className="mt-3 text-[18px] font-semibold">{p.titulo}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{p.texto}</p>
              <ul className="mt-4 space-y-2">
                {p.itens.map((i) => (
                  <li key={i} className="flex items-start gap-2 text-[14px]">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function ChamadaFinal() {
  return (
    <section id="contato" aria-labelledby="contato-titulo" className="relative overflow-hidden bg-sidebar text-sidebar-foreground">
      <TopoContours className="pointer-events-none absolute inset-0 h-full w-full text-sidebar-primary/35" rings={14} seed={4.1} cx={78} cy={40} spread={7} />
      <div className="relative mx-auto flex max-w-7xl flex-col gap-8 px-5 py-20 sm:px-8 md:flex-row md:items-end md:justify-between md:py-24">
        <div className="max-w-xl">
          <h2 id="contato-titulo" className="font-display-wide text-[clamp(1.9rem,3.2vw,2.8rem)] font-semibold leading-[1.08]">
            Faça a primeira consulta hoje.
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed text-sidebar-muted">
            Crie a conta do escritório e teste com os seus imóveis. Se preferir, mostramos a plataforma com um caso seu.
          </p>
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Link
            to="/signup"
            className="inline-flex h-12 items-center justify-center rounded-lg bg-sidebar-primary px-6 text-[15px] font-semibold text-sidebar-primary-foreground transition hover:brightness-110 focus-visible:outline-sidebar-ring"
          >
            Criar conta
          </Link>
          <a
            href="mailto:contato@geoterra.app?subject=Solicita%C3%A7%C3%A3o%20de%20demonstra%C3%A7%C3%A3o%20GeoTerra"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-sidebar-border px-6 text-[15px] font-semibold text-sidebar-foreground transition hover:bg-sidebar-accent focus-visible:outline-sidebar-ring"
          >
            <Mail className="h-4 w-4" aria-hidden="true" /> Pedir demonstração
          </a>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 text-[13px] text-muted-foreground sm:px-8 md:flex-row md:items-center md:justify-between">
        <span>© {new Date().getFullYear()} GeoTerra. Inteligência territorial para imóveis rurais.</span>
        <nav aria-label="Rodapé" className="flex flex-wrap gap-5">
          <Link to="/precos" className="hover:text-foreground">Preços</Link>
          <Link to="/login" className="hover:text-foreground">Entrar</Link>
          <Link to="/signup" className="hover:text-foreground">Criar conta</Link>
          <a href="mailto:contato@geoterra.app" className="hover:text-foreground">contato@geoterra.app</a>
        </nav>
      </div>
    </footer>
  );
}
