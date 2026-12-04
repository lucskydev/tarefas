// Funções puras do relatório (sem React, fáceis de testar).

export interface ReportRow {
  id: string;
  title: string | null;
  description: string | null;
  priority: string | null;
  due_at: string | null;
  due_has_time: number | null;
  recurrence: string | null;
  link: string | null;
  completed_at: string | null;
  folder_name: string | null;
}

export type GroupMode = "pasta" | "mes" | "nenhum";

const p2 = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

export function yearRange(year: number) {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

export function monthRange(ref = new Date()) {
  const first = new Date(ref.getFullYear(), ref.getMonth(), 1);
  const last = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
  return { from: localDate(first), to: localDate(last) };
}

// Datas locais "de" e "até" (inclusive) -> limites ISO UTC [início, fim) para comparar com completed_at.
export function toBounds(from: string, to: string): [string, string] {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return [start.toISOString(), end.toISOString()];
}

export function fmtDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : "";
}

export function fmtDue(iso: string | null, hasTime: number | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return hasTime
    ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : d.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export interface Group {
  label: string;
  rows: ReportRow[];
}

// Mantém a ordem de entrada (a consulta já ordena por data de conclusão).
export function groupRows(rows: ReportRow[], mode: GroupMode): Group[] {
  if (mode === "nenhum") return [{ label: "", rows }];
  const map = new Map<string, ReportRow[]>();
  for (const r of rows) {
    let key: string;
    if (mode === "pasta") key = r.folder_name ?? "Sem pasta";
    else {
      const d = new Date(r.completed_at as string);
      key = `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  let keys = [...map.keys()];
  keys =
    mode === "pasta"
      ? keys.sort((a, b) => a.localeCompare(b, "pt-BR"))
      : keys.sort();
  return keys.map((k) => {
    let label = k;
    if (mode === "mes") {
      const [y, m] = k.split("-");
      label = `${MONTH_NAMES[Number(m) - 1]} de ${y}`;
    }
    return { label, rows: map.get(k)! };
  });
}

export function countByPriority(rows: ReportRow[]) {
  const c = { alta: 0, normal: 0, baixa: 0 } as Record<string, number>;
  for (const r of rows)
    c[r.priority ?? "normal"] = (c[r.priority ?? "normal"] ?? 0) + 1;
  return c;
}

function csvCell(v: string): string {
  // Evita "injeção de fórmula" ao abrir no Excel/Planilhas: texto que começa com = + - @ vira texto literal.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

// Separador ";" e BOM UTF-8: abre direto no Excel em português, com acentos corretos.
export function buildCsv(rows: ReportRow[]): string {
  const header = [
    "Concluída em",
    "Título",
    "Pasta",
    "Prioridade",
    "Prazo",
    "Recorrência",
    "Descrição",
    "Link",
  ];
  const lines = [header.map(csvCell).join(";")];
  for (const r of rows) {
    lines.push(
      [
        fmtDate(r.completed_at),
        r.title ?? "",
        r.folder_name ?? "",
        r.priority ?? "",
        fmtDue(r.due_at, r.due_has_time),
        r.recurrence ?? "",
        r.description ?? "",
        (r.link ?? "").replace(/\r?\n/g, " | "),
      ]
        .map(csvCell)
        .join(";"),
    );
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}

export function downloadCsv(rows: ReportRow[], filename: string) {
  const blob = new Blob([buildCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
