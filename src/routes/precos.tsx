import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Check, Mail, Zap, Building2, Rocket, Plus } from "lucide-react";
import { GeoTerraLogo, TopoContours, FontLinks } from "@/components/AppSidebar";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/precos")({
  head: () => ({
    meta: [
      { title: "Planos e Preços — GeoTerra" },
      { name: "description", content: "Planos do GeoTerra: Starter, Profissional e Enterprise. Cobrança mensal ou anual com desconto." },
      { property: "og:title", content: "Planos e Preços — GeoTerra" },
      { property: "og:description", content: "Escolha o plano ideal para seu escritório técnico ou consultoria agroambiental." },
    ],
  }),
  component: PricingPage,
});

type Cycle = "mensal" | "anual";

interface Plan {
  key: string;
  name: string;
  Icon: React.ElementType;
  tagline: string;
  monthly: number; // in BRL
  annual: number; // monthly equivalent when paying annually
  highlight?: boolean;
  ctaLabel: string;
  ctaTo?: "/signup" | "/login";
  ctaHref?: string;
  features: string[];
  limits: { label: string; value: string }[];
}

const PLANS: Plan[] = [
  {
    key: "starter",
    name: "Starter",
    Icon: Zap,
    tagline: "Para profissionais autônomos e pequenas equipes começando.",
    monthly: 149,
    annual: 119,
    ctaLabel: "Começar agora",
    ctaTo: "/signup",
    limits: [
      { label: "Imóveis cadastrados", value: "Até 25" },
      { label: "Usuários", value: "1" },
      { label: "Licenças ambientais", value: "Até 50" },
    ],
    features: [
      "Cadastro de imóveis e clientes",
      "Diagnóstico automático básico",
      "Controle de licenças com alertas",
      "Relatórios PDF padrão",
      "Histórico de consultas",
    ],
  },
  {
    key: "profissional",
    name: "Profissional",
    Icon: Rocket,
    tagline: "Para escritórios técnicos e consultorias em crescimento.",
    monthly: 449,
    annual: 359,
    highlight: true,
    ctaLabel: "Assinar Profissional",
    ctaTo: "/signup",
    limits: [
      { label: "Imóveis cadastrados", value: "Até 250" },
      { label: "Usuários", value: "Até 8" },
      { label: "Licenças ambientais", value: "Ilimitadas" },
    ],
    features: [
      "Tudo do Starter",
      "Regras de diagnóstico personalizáveis",
      "Múltiplos perfis (admin/técnico/financeiro)",
      "Sincronização simulada CAR/SIGEF/MapBiomas",
      "Central de alertas unificada",
      "Anexos seguros em licenças",
      "Suporte prioritário por e-mail",
    ],
  },
  {
    key: "enterprise",
    name: "Enterprise",
    Icon: Building2,
    tagline: "Para operações de larga escala e integrações sob medida.",
    monthly: 0,
    annual: 0,
    ctaLabel: "Falar com vendas",
    ctaHref: "mailto:contato@geoterra.app?subject=Interesse%20no%20plano%20Enterprise%20GeoTerra",
    limits: [
      { label: "Imóveis cadastrados", value: "Ilimitados" },
      { label: "Usuários", value: "Ilimitados" },
      { label: "Licenças ambientais", value: "Ilimitadas" },
    ],
    features: [
      "Tudo do Profissional",
      "Integrações reais com CAR, SIGEF, IBAMA",
      "SSO / SAML",
      "SLA dedicado e onboarding assistido",
      "Multi-organização e hierarquia",
      "API e webhooks",
      "Gerente de conta dedicado",
    ],
  },
];

function PricingPage() {
  const [cycle, setCycle] = useState<Cycle>("anual");

  return (
    <div className="min-h-screen bg-background text-foreground">
      <FontLinks />
      <Header />

      <main>
        <section className="relative overflow-hidden border-b border-border">
          <div className="pointer-events-none absolute inset-0 bg-grid-carta opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" aria-hidden="true" />
          <div className="relative mx-auto flex max-w-7xl flex-col gap-8 px-5 pb-12 pt-14 sm:px-8 md:flex-row md:items-end md:justify-between md:pt-20">
            <div className="max-w-2xl">
              <h1 className="font-display-wide text-[clamp(2.2rem,4vw,3.4rem)] font-semibold leading-[1.05]">
                Planos para o tamanho da sua carteira
              </h1>
              <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-muted-foreground">
                Todos os planos incluem consulta de imóveis, diagnóstico, controle de licenças e histórico. O que muda é
                quantos imóveis, usuários e licenças você acompanha. Cancele quando quiser.
              </p>
            </div>

            <div className="shrink-0">
              <div
                role="radiogroup"
                aria-label="Ciclo de cobrança"
                className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-card"
              >
                <CycleButton active={cycle === "mensal"} onClick={() => setCycle("mensal")}>
                  Mensal
                </CycleButton>
                <CycleButton active={cycle === "anual"} onClick={() => setCycle("anual")}>
                  Anual
                  <span
                    className={cn(
                      "num ml-2 rounded-full px-1.5 py-0.5 text-[11.5px] font-semibold",
                      cycle === "anual" ? "bg-primary-foreground/20 text-primary-foreground" : "bg-success/12 text-success"
                    )}
                  >
                    −20%
                  </span>
                </CycleButton>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="Planos" className="mx-auto max-w-7xl px-5 py-12 sm:px-8 md:py-16">
          <div className="grid gap-5 lg:grid-cols-3">
            {PLANS.map((p) => (
              <PlanCard key={p.key} plan={p} cycle={cycle} />
            ))}
          </div>
          <p className="mt-6 text-[13px] text-muted-foreground">
            Valores em reais. No ciclo anual, o preço mostrado é o equivalente mensal.
          </p>
        </section>

        <FAQSection />

        <BottomCTA />
      </main>

      <Footer />
    </div>
  );
}

function CycleButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center rounded-lg px-4 text-[14px] font-medium transition-colors",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function PlanCard({ plan, cycle }: { plan: Plan; cycle: Cycle }) {
  const isEnterprise = plan.monthly === 0 && plan.annual === 0;
  const price = cycle === "mensal" ? plan.monthly : plan.annual;
  const Icon = plan.Icon;

  return (
    <article
      aria-labelledby={`plano-${plan.key}`}
      className={cn(
        "relative flex flex-col rounded-[14px] border bg-card p-6 sm:p-7",
        plan.highlight ? "border-primary shadow-panel ring-1 ring-primary" : "border-border shadow-card"
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Icon className="h-[18px] w-[18px] text-primary" aria-hidden="true" />
          <h2 id={`plano-${plan.key}`} className="font-display text-[19px] font-semibold">
            {plan.name}
          </h2>
        </div>
        {plan.highlight && (
          <span className="whitespace-nowrap rounded-full bg-primary px-2.5 py-0.5 text-[12px] font-semibold text-primary-foreground">
            Recomendado
          </span>
        )}
      </div>
      <p className="mt-2 min-h-[42px] text-[14px] leading-relaxed text-muted-foreground">{plan.tagline}</p>

      {/* Preço */}
      <div className="mt-5 min-h-[76px] border-t border-border pt-5">
        {isEnterprise ? (
          <div>
            <div className="font-display-wide text-[30px] font-semibold leading-none">Sob consulta</div>
            <div className="mt-2 text-[13px] text-muted-foreground">Proposta conforme volume e integrações</div>
          </div>
        ) : (
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-medium text-muted-foreground">R$</span>
              <span className="font-display-wide num text-[44px] font-semibold leading-none">{price}</span>
              <span className="text-[14px] text-muted-foreground">/mês</span>
            </div>
            <div className="num mt-2 text-[13px] text-muted-foreground">
              {cycle === "anual" ? `R$ ${(price * 12).toLocaleString("pt-BR")} cobrados por ano` : "Cobrado mensalmente"}
            </div>
          </div>
        )}
      </div>

      {/* CTA */}
      {plan.ctaTo ? (
        <Link
          to={plan.ctaTo}
          className={cn(
            "mt-6 inline-flex h-11 items-center justify-center rounded-lg px-5 text-[14.5px] font-semibold transition",
            plan.highlight
              ? "bg-primary text-primary-foreground hover:brightness-110"
              : "border border-border bg-card hover:border-primary hover:text-primary"
          )}
        >
          {plan.ctaLabel}
        </Link>
      ) : (
        <a
          href={plan.ctaHref}
          className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-5 text-[14.5px] font-semibold transition hover:border-primary hover:text-primary"
        >
          <Mail className="h-4 w-4" aria-hidden="true" /> {plan.ctaLabel}
        </a>
      )}

      {/* Limites */}
      <dl className="mt-6 divide-y divide-border rounded-lg border border-border bg-background text-[13.5px]">
        {plan.limits.map((l) => (
          <div key={l.label} className="flex items-center justify-between gap-3 px-3.5 py-2">
            <dt className="text-muted-foreground">{l.label}</dt>
            <dd className="num font-semibold">{l.value}</dd>
          </div>
        ))}
      </dl>

      {/* Recursos */}
      <ul className="mt-6 space-y-2.5 text-[14px]">
        {plan.features.map((f, i) => (
          <li key={f} className={cn("flex items-start gap-2.5", i === 0 && f.startsWith("Tudo do") && "font-medium")}>
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function FAQSection() {
  const faqs = [
    {
      q: "Posso trocar de plano depois?",
      a: "Sim. Você pode fazer upgrade ou downgrade a qualquer momento. Mudanças entram em vigor no próximo ciclo.",
    },
    {
      q: "Existe período de teste?",
      a: "Você pode criar uma conta gratuita e explorar a plataforma com dados de demonstração antes de assinar.",
    },
    {
      q: "Como funciona o desconto anual?",
      a: "Pagando anualmente você economiza 20% em relação à cobrança mensal, com a mesma flexibilidade.",
    },
    {
      q: "Quais formas de pagamento?",
      a: "Cartão de crédito, boleto e PIX para planos anuais. Enterprise pode ser faturado mediante contrato.",
    },
    {
      q: "Os dados ficam isolados entre organizações?",
      a: "Sim. Cada organização só acessa os próprios dados: o isolamento é aplicado no banco de dados (Row-Level Security), não só na tela.",
    },
    {
      q: "Posso cancelar a qualquer momento?",
      a: "Sim, sem multa. O acesso permanece até o fim do ciclo já pago.",
    },
  ];
  return (
    <section aria-labelledby="faq-titulo" className="border-t border-border bg-card">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 md:py-20 lg:grid-cols-[0.7fr_1.3fr]">
        <div>
          <h2 id="faq-titulo" className="font-display text-[clamp(1.7rem,2.6vw,2.3rem)] font-semibold leading-tight">
            Perguntas frequentes
          </h2>
          <p className="mt-3 text-[15.5px] text-muted-foreground">
            Não achou a resposta?{" "}
            <a href="mailto:contato@geoterra.app" className="font-medium text-primary underline-offset-4 hover:underline">
              Escreva para nós
            </a>
            .
          </p>
        </div>
        <div className="divide-y divide-border border-y border-border">
          {faqs.map((f) => (
            <details key={f.q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md py-3.5 text-[15.5px] font-semibold [&::-webkit-details-marker]:hidden">
                {f.q}
                <Plus className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-45" aria-hidden="true" />
              </summary>
              <p className="max-w-2xl pb-4 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function BottomCTA() {
  return (
    <section aria-labelledby="cta-precos" className="relative overflow-hidden bg-sidebar text-sidebar-foreground">
      <TopoContours className="pointer-events-none absolute inset-0 h-full w-full text-sidebar-primary/35" rings={14} seed={1.7} cx={80} cy={55} spread={7} />
      <div className="relative mx-auto flex max-w-7xl flex-col gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-end md:justify-between md:py-20">
        <div className="max-w-xl">
          <h2 id="cta-precos" className="font-display-wide text-[clamp(1.8rem,3vw,2.6rem)] font-semibold leading-[1.1]">
            Quer ver com um imóvel seu?
          </h2>
          <p className="mt-3 text-[16px] leading-relaxed text-sidebar-muted">
            Agende uma demonstração e mostramos a consulta, a ficha e o monitoramento com um caso real do seu escritório.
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
            className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-sidebar-border px-6 text-[15px] font-semibold transition hover:bg-sidebar-accent focus-visible:outline-sidebar-ring"
          >
            <Mail className="h-4 w-4" aria-hidden="true" /> Pedir demonstração
          </a>
        </div>
      </div>
    </section>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/landing" aria-label="GeoTerra — início" className="rounded-md">
          <GeoTerraLogo />
        </Link>
        <nav aria-label="Seções" className="hidden items-center gap-7 text-[14px] md:flex">
          <Link to="/landing" hash="como-funciona" className="text-muted-foreground transition-colors hover:text-foreground">Como funciona</Link>
          <Link to="/landing" hash="cruzamentos" className="text-muted-foreground transition-colors hover:text-foreground">Cruzamentos</Link>
          <Link to="/landing" hash="para-quem" className="text-muted-foreground transition-colors hover:text-foreground">Para quem</Link>
          <Link to="/precos" aria-current="page" className="font-medium text-foreground">Preços</Link>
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

function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 text-[13px] text-muted-foreground sm:px-8 md:flex-row md:items-center md:justify-between">
        <span>© {new Date().getFullYear()} GeoTerra. Inteligência territorial para imóveis rurais.</span>
        <nav aria-label="Rodapé" className="flex flex-wrap gap-5">
          <Link to="/landing" className="hover:text-foreground">Início</Link>
          <Link to="/login" className="hover:text-foreground">Entrar</Link>
          <Link to="/signup" className="hover:text-foreground">Criar conta</Link>
          <a href="mailto:contato@geoterra.app" className="hover:text-foreground">contato@geoterra.app</a>
        </nav>
      </div>
    </footer>
  );
}
