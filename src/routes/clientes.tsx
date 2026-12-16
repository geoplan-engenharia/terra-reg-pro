import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { useClients, useCreateClient, useUpdateClient, useDeleteClient } from "@/lib/queries";
import { useAuth } from "@/lib/auth";
import { Plus, X, Loader2, Pencil, Trash2, Search, Users, Mail, Phone } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CPFCNPJInput } from "@/components/CPFCNPJInput";
import { PhoneInput } from "@/components/PhoneInput";
import type { Client } from "@/lib/types";

export const Route = createFileRoute("/clientes")({
  head: () => ({ meta: [{ title: "Clientes — GeoTerra" }] }),
  component: Clientes,
});

type FormState = { name: string; document: string; email: string; phone: string };
const blank: FormState = { name: "", document: "", email: "", phone: "" };

function Clientes() {
  const { data: clientes = [], isLoading } = useClients();
  const create = useCreateClient();
  const update = useUpdateClient();
  const del = useDeleteClient();
  const { profile, canEditClients, isAdmin } = useAuth();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [form, setForm] = useState<FormState>(blank);
  const [confirmDel, setConfirmDel] = useState<Client | null>(null);
  const [busca, setBusca] = useState("");

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter((c) =>
      [c.name, c.document, c.email, c.phone].some((v) => (v ?? "").toLowerCase().includes(q))
    );
  }, [clientes, busca]);

  const iniciais = (nome: string) =>
    nome
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();

  const openNew = () => { setEditing(null); setForm(blank); setOpen(true); };
  const openEdit = (c: Client) => {
    setEditing(c);
    setForm({
      name: c.name ?? "",
      document: c.document ?? "",
      email: c.email ?? "",
      phone: c.phone ?? "",
    });
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      if (editing) {
        await update.mutateAsync({ id: editing.id, patch: form });
        toast.success("Cliente atualizado!");
      } else {
        await create.mutateAsync({ ...form, organization_id: profile.organization_id });
        toast.success("Cliente cadastrado!");
      }
      setOpen(false); setEditing(null); setForm(blank);
    } catch (err) { toast.error((err as Error).message); }
  };

  const handleDelete = async () => {
    if (!confirmDel) return;
    try {
      await del.mutateAsync(confirmDel.id);
      toast.success("Cliente excluído");
      setConfirmDel(null);
    } catch (err) { toast.error((err as Error).message); }
  };

  return (
    <AppLayout title="Clientes" subtitle="Cadastro de clientes e vínculo com imóveis">
      <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <label htmlFor="busca-clientes" className="sr-only">Buscar clientes</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="busca-clientes"
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Nome, CPF/CNPJ, e-mail ou telefone"
              className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-[13.5px] focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20"
            />
          </div>
          <div className="flex items-center justify-between gap-4 sm:justify-end">
            <p className="text-[13px] text-muted-foreground" aria-live="polite">
              <span className="num font-semibold text-foreground">{visiveis.length}</span>
              {busca ? ` de ${clientes.length}` : ""} cliente{clientes.length !== 1 ? "s" : ""}
            </p>
            {canEditClients && (
              <button onClick={openNew} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground hover:brightness-110">
                <Plus className="h-4 w-4" aria-hidden="true" /> Novo cliente
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card py-14 text-[13.5px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando clientes…
          </div>
        ) : clientes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
            <Users className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="text-[14.5px] font-medium">Nenhum cliente cadastrado</p>
              <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-muted-foreground">
                Cadastre os proprietários e empresas que você atende para vincular imóveis e licenças a cada um.
              </p>
            </div>
            {canEditClients && (
              <button onClick={openNew} className="inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground">
                <Plus className="h-4 w-4" aria-hidden="true" /> Cadastrar o primeiro cliente
              </button>
            )}
          </div>
        ) : visiveis.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-[13.5px] text-muted-foreground">
            Nenhum cliente encontrado para “{busca}”.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visiveis.map((c) => (
              <li key={c.id} className="group flex gap-3 rounded-xl border border-border bg-card p-4 shadow-card transition-colors hover:border-primary/40">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-secondary text-[13px] font-semibold text-secondary-foreground" aria-hidden="true">
                  {iniciais(c.name) || "?"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-semibold">{c.name}</div>
                  <div className="mt-0.5 font-mono text-[12.5px] text-muted-foreground">{c.document ?? "Sem documento"}</div>
                  {(c.email || c.phone) && (
                    <div className="mt-2 space-y-0.5 text-[12.5px] text-muted-foreground">
                      {c.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{c.email}</span>
                        </div>
                      )}
                      {c.phone && (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="num">{c.phone}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {canEditClients && (
                  <div className="flex flex-col gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      aria-label={`Editar ${c.name}`}
                      title="Editar"
                      className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setConfirmDel(c)}
                        aria-label={`Excluir ${c.name}`}
                        title="Excluir"
                        className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-[2000] grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="cliente-form-titulo">
          <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel">
            <div className="flex items-center justify-between">
              <h2 id="cliente-form-titulo" className="font-display text-[17px] font-semibold">{editing ? "Editar cliente" : "Novo cliente"}</h2>
              <button type="button" aria-label="Fechar" onClick={() => { setOpen(false); setEditing(null); }} className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="cliente-nome" className="text-[13px] font-medium">Nome</label>
                <input
                  id="cliente-nome"
                  autoFocus
                  required value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20"
                />
              </div>
              <div>
                <span className="text-[13px] font-medium">CPF/CNPJ</span>
                <div className="mt-1">
                  <CPFCNPJInput
                    value={form.document}
                    onChange={(v) => setForm({ ...form, document: v })}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="cliente-email" className="text-[13px] font-medium">E-mail</label>
                <input
                  id="cliente-email"
                  type="email" value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/20"
                />
              </div>
              <div>
                <span className="text-[13px] font-medium">Telefone</span>
                <div className="mt-1">
                  <PhoneInput
                    value={form.phone}
                    onChange={(v) => setForm({ ...form, phone: v })}
                  />
                </div>
              </div>
            </div>
            <button type="submit" disabled={create.isPending || update.isPending}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-60">
              {(create.isPending || update.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? "Salvar alterações" : "Cadastrar cliente"}
            </button>
          </form>
        </div>
      )}

      {confirmDel && (
        <div className="fixed inset-0 z-[2000] grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]" role="alertdialog" aria-modal="true" aria-labelledby="excluir-titulo">
          <div className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-5 shadow-panel">
            <h2 id="excluir-titulo" className="font-display text-[17px] font-semibold">Excluir cliente?</h2>
            <p className="text-[13.5px] text-muted-foreground">
              Esta ação removerá <strong className="text-foreground">{confirmDel.name}</strong> permanentemente. Imóveis e licenças vinculados podem ficar sem cliente.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDel(null)} className="h-9 rounded-md border border-border px-3 text-[13px] font-medium hover:bg-accent">
                Cancelar
              </button>
              <button
                onClick={handleDelete}
                disabled={del.isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-destructive px-3 text-[13px] font-semibold text-destructive-foreground hover:brightness-110 disabled:opacity-60"
              >
                {del.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
