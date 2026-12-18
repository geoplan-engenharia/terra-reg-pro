// Importação do crédito rural (SICOR / Banco Central) feita pelo navegador do super admin.
//
// O BCB publica, por ano, dois arquivos nacionais grandes (dados abertos):
//   SICOR_OPERACAO_BASICA_ESTADO_<ano>.gz  ~50 MB  — uma linha por operação (UF, valor, datas…)
//   sicor_glebas_wkt_<ano>.gz             ~270 MB — polígonos das glebas financiadas (WKT)
// O navegador baixa os dois pela rota /api/public/sicor-file (o site do BCB não libera CORS),
// descompacta em fluxo, fica só com as operações da UF escolhida, junta cada gleba às suas
// operações e envia as glebas prontas em lotes para /api/public/ingest-remote (client_rows).
// Glebas com o mesmo desenho em anos diferentes (o mesmo talhão financiado de novo) viram
// uma feição só, com a lista de operações.

import { supabase } from "@/integrations/supabase/client";

export interface SicorProgress {
  stage: "dominios" | "operacoes" | "glebas" | "enviando";
  year?: number;
  /** linhas lidas (operações/glebas) ou glebas enviadas */
  done: number;
  total: number | null;
  failed: number;
  message: string;
}

export interface SicorDeps {
  jobId: string;
  uf: string;
  years: number[];
  call: <T>(body: Record<string, unknown>) => Promise<T>;
  isCancelled: () => Promise<boolean>;
  onProgress: (p: SicorProgress) => void;
  sleep: (ms: number) => Promise<void>;
}

// ---------- leitura dos arquivos ----------------------------------------
async function openFile(name: string): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre novamente.");
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch(`/api/public/sicor-file?f=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${token}` } });
    } catch { /* rede */ }
    if (res?.ok && res.body) return res;
    if (attempt >= 4) {
      const msg = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : null;
      throw new Error(`Não foi possível baixar ${name} do Banco Central${msg ? `: ${msg}` : ""}`);
    }
    await new Promise((r) => setTimeout(r, 3000 * 2 ** attempt));
  }
}

async function* gzLines(name: string): AsyncGenerator<string> {
  const res = await openFile(name);
  const reader = res.body!
    .pipeThrough(new DecompressionStream("gzip"))
    .pipeThrough(new TextDecoderStream())
    .getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i: number;
    let start = 0;
    while ((i = buf.indexOf("\n", start)) >= 0) {
      yield buf.slice(start, i).replace(/\r$/, "");
      start = i + 1;
    }
    buf = buf.slice(start);
  }
  if (buf) yield buf;
}

async function csvLatin1(name: string): Promise<string[][]> {
  const res = await openFile(name);
  const text = new TextDecoder("windows-1252").decode(await res.arrayBuffer());
  return text.split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith("<"))
    .map((l) => l.split(";").map((c) => c.replace(/^"|"$/g, "").trim()));
}

// ---------- tabelas de domínio ----------------------------------------------
interface Dominios {
  empreend: Map<string, { finalidade: string; atividade: string; modalidade: string; produto: string }>;
  programa: Map<string, string>;
  fonte: Map<string, string>;
  ifs: Map<string, string>;
}

async function loadDominios(): Promise<Dominios> {
  const [emp, prog, fonte, ifs] = await Promise.all([
    csvLatin1("Empreendimento.csv"), csvLatin1("Programa.csv"), csvLatin1("FonteRecursos.csv"),
    csvLatin1("DadosBrutos/SICOR_LISTA_IFS.csv"),
  ]);
  const cap = (s: string) => s ? s.charAt(0) + s.slice(1).toLowerCase() : s;
  return {
    empreend: new Map(emp.map((c) => [c[0], { finalidade: c[3] ?? "", atividade: c[4] ?? "", modalidade: cap(c[5] ?? ""), produto: cap(c[6] ?? "") }])),
    programa: new Map(prog.map((c) => [c[0], c[1] ?? ""])),
    fonte: new Map(fonte.map((c) => [c[0], c[1] ?? ""])),
    ifs: new Map(ifs.map((c) => [c[0], c[1] ?? ""])),
  };
}

// ---------- operações ------------------------------------------------------------
// tupla compacta para caber centenas de milhares na memória
type Op = [ano: number, ref: string, emissao: string, vencimento: string, valor: number, area: number,
  juros: number, empreend: string, programa: string, fonte: string, ifCnpj: string];

const num = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) ? n : 0; };

async function loadOps(year: number, uf: string, deps: SicorDeps, ops: Map<string, Op>) {
  let n = 0;
  for await (const line of gzLines(`DadosBrutos/SICOR_OPERACAO_BASICA_ESTADO_${year}.gz`)) {
    if (++n % 200_000 === 0) {
      deps.onProgress({ stage: "operacoes", year, done: n, total: null, failed: 0, message: `Lendo operações de ${year}: ${n.toLocaleString("pt-BR")} linhas` });
      if (await deps.isCancelled()) throw new Error("Importação cancelada pelo usuário");
    }
    if (line.charCodeAt(0) === 35 /* # */) continue;
    const c = line.split(";");
    if (c[9] !== uf) continue;
    ops.set(`${c[0]}:${c[1]}`, [year, c[0], c[3] ?? "", c[4] ?? "", num(c[27]), num(c[32]), num(c[22]), c[12] ?? "", c[13] ?? "", c[7] ?? "", c[2] ?? ""]);
  }
}

// ---------- geometria (WKT → anéis) -------------------------------------------
type Ring = Float64Array; // x0,y0,x1,y1...
type Poly = Ring[];

function parseRing(s: string): Ring | null {
  const pts = s.split(",");
  if (pts.length < 4) return null;
  const out = new Float64Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i].trim().split(/\s+/);
    const x = Number(p[0]), y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out[i * 2] = Math.round(x * 1e6) / 1e6;
    out[i * 2 + 1] = Math.round(y * 1e6) / 1e6;
  }
  return out;
}

function parseWkt(wkt: string): Poly[] | null {
  const t = wkt.trim();
  const upper = t.slice(0, 16).toUpperCase();
  const body = t.slice(t.indexOf("("));
  let polys: string[];
  if (upper.startsWith("MULTIPOLYGON")) {
    const inner = body.replace(/^\(\s*\(\s*\(/, "").replace(/\)\s*\)\s*\)\s*$/, "");
    polys = inner.split(/\)\s*\)\s*,\s*\(\s*\(/);
  } else if (upper.startsWith("POLYGON")) {
    polys = [body.replace(/^\(\s*\(/, "").replace(/\)\s*\)\s*$/, "")];
  } else return null;
  const out: Poly[] = [];
  for (const p of polys) {
    const rings = p.split(/\)\s*,\s*\(/).map(parseRing).filter((r): r is Ring => !!r);
    if (rings.length) out.push(rings);
  }
  return out.length ? out : null;
}

// hash de 64 bits (duas FNV-1a) das coordenadas arredondadas a ~1 m: mesmo talhão, mesma chave
function geomKey(polys: Poly[]): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (const poly of polys) for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const v = Math.round(ring[i] * 1e5);
    h1 = Math.imul(h1 ^ (v & 0xffff), 16777619); h1 = Math.imul(h1 ^ (v >>> 16), 16777619);
    h2 = Math.imul(h2 ^ (v >>> 8), 2246822507); h2 = Math.imul(h2 ^ (v & 0xff), 3266489909);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

function toGeoJSON(polys: Poly[]): GeoJSON.Geometry {
  const ringArr = (r: Ring) => { const a: number[][] = []; for (let i = 0; i < r.length; i += 2) a.push([r[i], r[i + 1]]); return a; };
  return polys.length === 1
    ? { type: "Polygon", coordinates: polys[0].map(ringArr) }
    : { type: "MultiPolygon", coordinates: polys.map((p) => p.map(ringArr)) };
}

// ---------- propriedades legíveis ------------------------------------------
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

function buildProps(opsList: Op[], d: Dominios): Record<string, unknown> {
  const sorted = [...opsList].sort((a, b) => b[0] - a[0] || b[2].localeCompare(a[2]));
  const operacoes = sorted.slice(0, 30).map((o) => {
    const e = d.empreend.get(o[7]);
    return {
      ano: o[0], ref_bacen: o[1], emissao: o[2], vencimento: o[3], valor: o[4], area_financiada_ha: o[5], juros_aa: o[6],
      finalidade: e?.finalidade ?? null, atividade: e?.atividade ?? null, modalidade: e?.modalidade ?? null, produto: e?.produto ?? null,
      programa: d.programa.get(o[8]) ?? null, fonte_recursos: d.fonte.get(o[9]) ?? null, instituicao: d.ifs.get(o[10]) ?? null,
    };
  });
  const total = sorted.reduce((s, o) => s + o[4], 0);
  const last = operacoes[0];
  const produtos = [...new Set(operacoes.map((o) => o.produto).filter(Boolean))].slice(0, 6);
  return {
    // chaves lidas pelo banco (denominação e situação da feição) e pelo resumo da ficha do CAR
    nome: `Gleba financiada${last?.produto ? ` — ${last.produto}` : ""}`,
    situacao: [last?.finalidade, last?.ano].filter(Boolean).join(" · "),
    "Operações": sorted.length,
    "Valor financiado": brl(total),
    "Última operação": last ? `${last.finalidade ?? ""} ${last.produto ?? ""} (${last.ano})`.trim() : null,
    "Produtos": produtos.join(", "),
    ultimo_ano: last?.ano ?? null,
    valor_total: Math.round(total * 100) / 100,
    operacoes,
  };
}

// ---------- laço principal -------------------------------------------------------
export async function runSicorIngest(deps: SicorDeps): Promise<{ inserted: number; failed: number; total: number }> {
  const { uf, years } = deps;
  const cancelledErr = () => new Error("Importação cancelada pelo usuário");
  const say = async (log: string, total?: number) => {
    await deps.call({ action: "client_rows", job_id: deps.jobId, features: [], log, ...(total ? { total } : {}) }).catch(() => undefined);
  };

  deps.onProgress({ stage: "dominios", done: 0, total: null, failed: 0, message: "Baixando tabelas do Banco Central" });
  const dom = await loadDominios();

  // glebas únicas (por desenho) com as chaves das operações
  const glebas = new Map<string, { polys: Poly[]; ops: string[] }>();
  const ops = new Map<string, Op>();
  let failed = 0;

  for (const year of years) {
    await say(`Lendo operações de crédito rural de ${year} (${uf})...`);
    await loadOps(year, uf, deps, ops);
    await say(`Lendo glebas de ${year}: ${ops.size.toLocaleString("pt-BR")} operações do ${uf} até agora...`);
    let n = 0;
    for await (const line of gzLines(`sicor_glebas_wkt_${year}.gz`)) {
      if (++n % 100_000 === 0) {
        deps.onProgress({ stage: "glebas", year, done: n, total: null, failed, message: `Glebas de ${year}: ${n.toLocaleString("pt-BR")} lidas, ${glebas.size.toLocaleString("pt-BR")} do ${uf}` });
        if (await deps.isCancelled()) throw cancelledErr();
      }
      if (line.charCodeAt(0) === 35) continue;
      const a = line.indexOf(";"), b = line.indexOf(";", a + 1), c = line.indexOf(";", b + 1);
      if (c < 0) continue;
      const key = `${line.slice(0, a)}:${line.slice(a + 1, b)}`;
      if (!ops.has(key)) continue;
      const polys = parseWkt(line.slice(c + 1));
      if (!polys) { failed++; continue; }
      const gk = geomKey(polys);
      const g = glebas.get(gk);
      if (g) { if (!g.ops.includes(key)) g.ops.push(key); }
      else glebas.set(gk, { polys, ops: [key] });
    }
    await say(`${year} lido: ${glebas.size.toLocaleString("pt-BR")} glebas únicas do ${uf}.`);
  }

  // envio em lotes
  const total = glebas.size;
  await say(`Gravando ${total.toLocaleString("pt-BR")} glebas do ${uf}...`, total);
  const BATCH = 200;
  let inserted = 0;
  let batch: Record<string, unknown>[] = [];
  const flush = async () => {
    if (!batch.length) return;
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await deps.call<{ inserted: number; failed: number; cancelled?: boolean }>({
          action: "client_rows", job_id: deps.jobId, features: batch, total,
        });
        if (r.cancelled) throw cancelledErr();
        inserted += r.inserted; failed += r.failed;
        break;
      } catch (e) {
        if (/cancelada/i.test((e as Error).message) || attempt >= 8) throw e;
        await deps.sleep(Math.min(60_000, 2000 * 2 ** attempt));
      }
    }
    batch = [];
    deps.onProgress({ stage: "enviando", done: inserted, total, failed, message: `Gravadas ${inserted.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")} glebas` });
    await deps.sleep(300);
  };
  for (const [gk, g] of glebas) {
    const list = g.ops.map((k) => ops.get(k)!).filter(Boolean);
    batch.push({ id: `sicor-${gk}`, geometry: toGeoJSON(g.polys), properties: buildProps(list, dom) });
    glebas.delete(gk); // libera memória à medida que envia
    if (batch.length >= BATCH) {
      await flush();
      if (inserted % 5000 < BATCH && await deps.isCancelled()) throw cancelledErr();
    }
  }
  await flush();
  return { inserted, failed, total };
}
