import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { useLicenses } from "@/lib/queries";
import { LicenseModal } from "@/components/LicenseModal";
import { LicenseDetailPanel } from "@/components/LicenseDetailPanel";
import { Plus, AlertTriangle, Paperclip, FileCheck2, Loader2, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import type { EnvironmentalLicense } from "@/lib/types";
import { useGuardTrial } from "@/components/TrialGuard";

export const Route = createFileRoute("/licencas")({
  head: () => ({ meta: [{ title: "Licenças Ambientais — GeoTerra" }] }),
  component: Licencas,
});

function diasAte(date: string | null): number | null {
  if (!date) return null;
  const d = new Date(date); const t = new Date();
  return Math.ceil((d.getTime() - t.getTime()) / (1000 * 60 * 60 * 24));
}

const emDias = (d: number) => (d === 0 ? "hoje" : `em ${d} dia${d === 1 ? "" : "s"}`);

function getNivel(dias: number | null) {
  if (dias === null) return { key: "sem", label: "Sem vencimento", classes: "border-border bg-muted text-muted-foreground" };
  if (dias < 0) return { key: "vencidas", label: `Vencida há ${Math.abs(dias)} dia${dias === -1 ? "" : "s"}`, classes: "border-destructive/30 bg-destructive/10 text-destructive" };
  if (dias <= 30) return { key: "d30", label: `Vence ${emDias(dias)}`, classes: "border-destructive/30 bg-destructive/10 text-destructive" };
  if (dias <= 90) return { key: "d90", label: `Vence ${emDias(dias)}`, classes: "border-warning/30 bg-warning/10 text-warning" };
  if (dias <= 180) return { key: "d180", label: `Vence ${emDias(dias)}`, classes: "border-info/30 bg-info/10 text-info" };
  return { key: "ok", label: `Em dia (${dias} dias)`, classes: "border-success/30 bg-success/10 text-success" };
}

const JANELAS = [
  { key: "vencidas", label: "Vencidas", rule: "bg-destructive" },
  { key: "d30", label: "Até 30 dias", rule: "bg-destructive" },
  { key: "d90", label: "31 a 90 dias", rule: "bg-warning" },
  { key: "d180", label: "91 a 180 dias", rule: "bg-info" },
  { key: "ok", label: "Em dia", rule: "bg-success" },
] as const;

function Licencas() {
  const { canEditLicenses } = useAuth();
  const { data: licencas = [], isLoading } = useLicenses();
  const guardTrial = useGuardTrial();
  const [editing, setEditing] = useState<EnvironmentalLicense | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [janela, setJanela] = useState<string | null>(null);
  const contagem = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const l of licencas) {
      const k = getNivel(diasAte(l.expiration_date)).key;
      acc[k] = (acc[k] ?? 0) + 1;
    }
    return acc;
  }, [licencas]);
  const visiveis = janela ? licencas.filter((l) => getNivel(diasAte(l.expiration_date)).key === janela) : licencas;

  const openNew = () => { if (guardTrial()) return; setEditing(null); setModalOpen(true); };
  const openEdit = (l: EnvironmentalLicense) => { setEditing(l); setModalOpen(true); setDetailId(null); };

  return (
    <AppLayout title="Licenças" subtitle="Avisos automáticos a 180, 90 e 30 dias do vencimento">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <p className="text-[13px] text-muted-foreground">
            <span className="num font-semibold text-foreground">{licencas.length}</span> licença{licencas.length !== 1 ? "s" : ""} cadastrada{licencas.length !== 1 ? "s" : ""}. Clique numa janela para filtrar.
          </p>
          {canEditLicenses && (
            <button onClick={openNew} className="inline-flex h-9 items-center gap-2 self-start rounded-lg bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:brightness-110 sm:self-auto">
              <Plus className="h-4 w-4" aria-hidden="true" /> Nova licença
            </button>
          )}
        </div>

        {/* Janelas de vencimento */}
        <div role="group" aria-label="Filtrar por janela de vencimento" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border shadow-card sm:grid-cols-5">
          {JANELAS.map((j) => {
            const active = janela === j.key;
            const n = contagem[j.key] ?? 0;
            return (
              <button
                key={j.key}
                type="button"
                aria-pressed={active}
                onClick={() => setJanela(active ? null : j.key)}
                className={cn("relative bg-card px-4 py-3.5 text-left transition-colors last:col-span-2 sm:last:col-span-1", active ? "bg-accent" : "hover:bg-accent/50")}
              >
                <span aria-hidden="true" className={cn("absolute inset-x-4 top-0 h-[3px] rounded-b", j.rule, n === 0 && "opacity-25")} />
                <span className="font-display-wide num block text-[24px] font-semibold leading-none">{n}</span>
                <span className="mt-1 block text-[12.5px] text-muted-foreground">{j.label}</span>
              </button>
            );
          })}
        </div>

        <section aria-label="Licenças" className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-[13.5px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando licenças…
            </div>
          ) : licencas.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <FileCheck2 className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="text-[14.5px] font-medium">Nenhuma licença cadastrada</p>
                <p className="mx-auto mt-1 max-w-md text-[13.5px] text-muted-foreground">
                  Cadastre LP, LI, LO, outorgas e demais licenças dos clientes. O GeoTerra avisa a 180, 90 e 30 dias do vencimento.
                </p>
              </div>
              {canEditLicenses && (
                <button onClick={openNew} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground">
                  <Plus className="h-4 w-4" aria-hidden="true" /> Cadastrar a primeira licença
                </button>
              )}
            </div>
          ) : visiveis.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <p className="text-[13.5px] text-muted-foreground">Nenhuma licença nessa janela.</p>
              <button type="button" onClick={() => setJanela(null)} className="text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
                Mostrar todas
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-[12px] text-muted-foreground">
                  <tr className="text-left">
                    <th scope="col" className="px-5 py-2.5 font-medium">Tipo</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Número</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Imóvel</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Cliente</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Emissão</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Vencimento</th>
                    <th scope="col" className="px-5 py-2.5 font-medium">Situação</th>
                    <th scope="col" className="w-8"><span className="sr-only">Abrir</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((l) => {
                    const dias = diasAte(l.expiration_date);
                    const nivel = getNivel(dias);
                    return (
                      <tr
                        key={l.id}
                        onClick={() => setDetailId(l.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setDetailId(l.id);
                          }
                        }}
                        tabIndex={0}
                        aria-label={`Abrir licença ${l.license_type} ${l.license_number ?? ""}`}
                        className="group cursor-pointer border-t border-border transition-colors hover:bg-accent/40 focus-visible:bg-accent/40"
                      >
                        <td className="px-5 py-3">
                          <span className="inline-flex h-6 min-w-10 items-center justify-center rounded border border-primary/25 bg-primary/8 px-1.5 font-mono text-[12px] font-medium text-primary">
                            {l.license_type}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-[12.5px]">
                          <span className="inline-flex items-center gap-1.5">
                            {l.attachment_url && <Paperclip className="h-3 w-3 text-primary" aria-label="Com anexo" />}
                            {l.license_number ?? "—"}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-[13px] font-medium">{l.property_name ?? "—"}</td>
                        <td className="px-3 py-3 text-[13px] text-muted-foreground">{l.client_name ?? "—"}</td>
                        <td className="num px-3 py-3 text-[13px]">{l.issue_date ? new Date(l.issue_date).toLocaleDateString("pt-BR") : "—"}</td>
                        <td className="num px-3 py-3 text-[13px] font-medium">
                          {l.expiration_date ? new Date(l.expiration_date).toLocaleDateString("pt-BR") : "—"}
                        </td>
                        <td className="px-5 py-3">
                          <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-medium", nivel.classes)}>
                            {dias !== null && dias <= 90 && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                            {nivel.label}
                          </span>
                        </td>
                        <td className="pr-4 text-muted-foreground">
                          <ChevronRight className="h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <LicenseModal license={editing} open={modalOpen} onClose={() => setModalOpen(false)} />
      <LicenseDetailPanel
        licenseId={detailId}
        open={!!detailId}
        onClose={() => setDetailId(null)}
        onEdit={() => {
          const lic = licencas.find((x) => x.id === detailId);
          if (lic) openEdit(lic);
        }}
      />
    </AppLayout>
  );
}
