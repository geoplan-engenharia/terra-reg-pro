// Ficha do imóvel em PDF (A4 retrato): identificação, matrícula inferida,
// registros fundiários, confrontantes, restrições, crédito rural e outorgas.
import { jsPDF } from "jspdf";
import {
  CONFIANCA_META, fmtCcir, fmtHa, fmtMatricula, kindMeta,
  type FeatureDetails, type PropertyIntel,
} from "./intel";

export interface FichaPdfContext {
  title: string;
  subtitle: string;
  intel: PropertyIntel;
  feature?: FeatureDetails | null;
  organizationName?: string;
  emittedBy?: string;
  geometry?: GeoJSON.Geometry | null;
}

const GREEN: [number, number, number] = [22, 78, 54];
const INK: [number, number, number] = [30, 35, 33];
const MUTED: [number, number, number] = [110, 118, 114];
const LINE: [number, number, number] = [220, 224, 221];

export function exportFichaPDF(ctx: FichaPdfContext): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = 0;

  const header = () => {
    doc.setFillColor(...GREEN);
    doc.rect(0, 0, W, 64, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Ficha do imóvel rural", M, 30);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`GeoTerra · Inteligência territorial${ctx.organizationName ? " · " + ctx.organizationName : ""}`, M, 47);
    doc.text(new Date(ctx.intel.gerado_em ?? Date.now()).toLocaleString("pt-BR"), W - M, 47, { align: "right" });
    y = 88;
  };
  const ensure = (h: number) => { if (y + h > H - 50) { doc.addPage(); header(); } };
  const h2 = (t: string) => {
    ensure(34);
    doc.setTextColor(...GREEN); doc.setFont("helvetica", "bold"); doc.setFontSize(11);
    doc.text(t.toUpperCase(), M, y);
    doc.setDrawColor(...LINE); doc.line(M, y + 5, W - M, y + 5);
    y += 20;
  };
  const kv = (rows: [string, string][]) => {
    doc.setFontSize(9);
    for (const [k, v] of rows) {
      const lines = doc.splitTextToSize(v || "—", W - M * 2 - 140);
      ensure(14 * lines.length);
      doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal"); doc.text(k, M, y);
      doc.setTextColor(...INK); doc.setFont("helvetica", "bold"); doc.text(lines, M + 140, y);
      y += 13 * lines.length + 2;
    }
    y += 4;
  };
  const table = (cols: { h: string; w: number }[], rows: string[][]) => {
    const x0 = M;
    ensure(22);
    doc.setFillColor(243, 245, 244); doc.rect(x0, y - 10, W - M * 2, 16, "F");
    doc.setFontSize(8); doc.setFont("helvetica", "bold"); doc.setTextColor(...MUTED);
    let x = x0 + 4;
    for (const c of cols) { doc.text(c.h, x, y); x += c.w; }
    y += 14;
    doc.setFont("helvetica", "normal"); doc.setTextColor(...INK);
    for (const r of rows) {
      const wrapped = r.map((cell, i) => doc.splitTextToSize(cell || "—", cols[i].w - 8));
      const hRow = Math.max(...wrapped.map((w) => w.length)) * 10 + 4;
      ensure(hRow);
      x = x0 + 4;
      wrapped.forEach((w, i) => { doc.text(w, x, y); x += cols[i].w; });
      y += hRow;
      doc.setDrawColor(...LINE); doc.line(x0, y - 8, W - M, y - 8);
    }
    y += 6;
  };
  const note = (t: string) => {
    doc.setFontSize(8.5); doc.setFont("helvetica", "italic"); doc.setTextColor(...MUTED);
    const lines = doc.splitTextToSize(t, W - M * 2);
    ensure(lines.length * 11);
    doc.text(lines, M, y); y += lines.length * 11 + 6;
  };

  header();
  const { intel, feature } = ctx;

  // Identificação
  doc.setTextColor(...INK); doc.setFont("helvetica", "bold"); doc.setFontSize(14);
  doc.text(doc.splitTextToSize(ctx.title, W - M * 2), M, y); y += 18;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
  doc.text(ctx.subtitle, M, y); y += 20;

  // Destaque da matrícula
  const best = intel.matriculas[0];
  ensure(60);
  doc.setFillColor(240, 247, 243); doc.setDrawColor(190, 220, 204);
  doc.roundedRect(M, y, W - M * 2, 50, 6, 6, "FD");
  doc.setFontSize(8); doc.setTextColor(...MUTED); doc.setFont("helvetica", "bold");
  doc.text("MATRÍCULA", M + 12, y + 16);
  doc.setFontSize(18); doc.setTextColor(...GREEN);
  doc.text(best ? intel.matriculas.slice(0, 4).map((m) => fmtMatricula(m.matricula)).join(" · ") : "Não encontrada", M + 12, y + 38);
  if (best) {
    doc.setFontSize(8.5); doc.setTextColor(...INK); doc.setFont("helvetica", "normal");
    doc.text(`${CONFIANCA_META[best.confianca].label} · fonte ${best.fonte.toUpperCase()}`, W - M - 12, y + 38, { align: "right" });
  }
  y += 66;

  h2("Identificação");
  kv([
    ["Área calculada", fmtHa(intel.area_ha, 4)],
    ["Centroide (lat, long)", `${intel.centroide[1].toFixed(6)}, ${intel.centroide[0].toFixed(6)}`],
    ...(feature ? [
      ["Base de origem", `${kindMeta(feature.kind).label} — ${feature.layer_name}`] as [string, string],
      ["Código", feature.external_id ?? "—"] as [string, string],
      ["Município / UF", `${feature.municipality ?? "—"} / ${feature.uf ?? "—"}`] as [string, string],
      ["Situação na base", feature.status_label ?? "—"] as [string, string],
    ] : []),
  ]);

  h2("Matrículas encontradas");
  if (intel.matriculas.length) {
    table(
      [{ h: "Matrícula", w: 80 }, { h: "Confiança", w: 80 }, { h: "Fonte", w: 60 }, { h: "Denominação", w: 150 }, { h: "CCIR / certificação", w: 145 }],
      intel.matriculas.map((m) => [
        fmtMatricula(m.matricula), m.confianca, m.fonte.toUpperCase(), m.denominacao ?? "—",
        [m.ccir ? fmtCcir(m.ccir) : null, m.certificacao].filter(Boolean).join(" / ") || "—",
      ]),
    );
  } else note("Nenhuma matrícula foi encontrada nas bases consultadas (SIGEF e CAR). Consulte a certidão no cartório de registro de imóveis.");

  h2("Registros fundiários sobrepostos (SIGEF/SNCI)");
  if (intel.fundiario.length) {
    table(
      [{ h: "Base", w: 50 }, { h: "Denominação", w: 150 }, { h: "Matrícula", w: 70 }, { h: "Situação", w: 80 }, { h: "Área", w: 75 }, { h: "% do imóvel", w: 90 }],
      intel.fundiario.map((p) => [
        (p.kind ?? "").toUpperCase(), p.denominacao ?? "—", (p.matriculas ?? []).map(fmtMatricula).join(", ") || "—",
        p.status ?? "—", fmtHa(p.area_ha), p.pct_imovel != null ? `${p.pct_imovel}%` : "—",
      ]),
    );
  } else note("Nenhuma parcela certificada sobreposta ao imóvel nas camadas carregadas.");

  h2("Confrontantes");
  if (intel.confrontantes.length) {
    table(
      [{ h: "Lado", w: 65 }, { h: "Base", w: 45 }, { h: "Denominação", w: 150 }, { h: "Matrícula", w: 85 }, { h: "Código", w: 170 }],
      intel.confrontantes.map((c) => [
        c.lado ?? "—", (c.base ?? "").toUpperCase(), c.denominacao ?? "—",
        (c.matriculas ?? []).map(fmtMatricula).join(", ") || "—", c.certificacao ?? c.external_id ?? "—",
      ]),
    );
    note("Confrontantes com georreferenciamento (SIGEF/SNCI) têm prioridade sobre o CAR. O lado é aproximado, a partir do centro do imóvel.");
  } else note("Nenhum confrontante encontrado nas camadas carregadas.");

  h2("Restrições ambientais e territoriais");
  if (intel.restricoes.length) {
    table(
      [{ h: "Tipo", w: 120 }, { h: "Identificação", w: 160 }, { h: "Área sobre o imóvel", w: 110 }, { h: "% do imóvel", w: 125 }],
      intel.restricoes.map((r) => [
        kindMeta(r.kind).label, r.denominacao ?? r.external_id ?? r.layer, fmtHa(r.inter_ha), `${r.pct_imovel}%`,
      ]),
    );
  } else note("Nenhuma restrição encontrada nas camadas ambientais carregadas.");

  if (intel.credito_rural.length) {
    h2("Crédito rural (glebas financiadas)");
    table(
      [{ h: "Camada", w: 160 }, { h: "Área sobre o imóvel", w: 120 }, { h: "% do imóvel", w: 100 }, { h: "Detalhes", w: 135 }],
      intel.credito_rural.map((c) => [
        c.layer, fmtHa(c.inter_ha), c.pct_imovel != null ? `${c.pct_imovel}%` : "—",
        Object.entries(c.properties ?? {}).slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(" · "),
      ]),
    );
  }

  if (intel.outorgas.length) {
    h2("Outorgas de água (até 2 km)");
    table(
      [{ h: "Identificação", w: 200 }, { h: "Situação", w: 120 }, { h: "Distância", w: 100 }, { h: "Posição", w: 95 }],
      intel.outorgas.map((o) => [
        o.denominacao ?? o.external_id ?? o.layer, o.status ?? "—", `${o.dist_m ?? 0} m`, o.dentro ? "Dentro" : "Fora",
      ]),
    );
  }

  ensure(60);
  y += 6;
  note("Dados obtidos de cópias de bases públicas (INCRA/SIGEF, SICAR, IBAMA, INPE, FUNAI, MMA, ANA) na data indicada. O CAR é autodeclaratório. Esta ficha não substitui a certidão de matrícula nem documentos oficiais.");
  if (ctx.emittedBy) note(`Emitido por ${ctx.emittedBy}.`);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal");
    doc.text(`Página ${i} de ${pages}`, W - M, H - 24, { align: "right" });
  }
  return doc.output("blob");
}
