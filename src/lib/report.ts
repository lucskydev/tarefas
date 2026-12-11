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
  is_note: number | null;
  is_event: number | null;
  updated_at: string | null;
  ref_date?: string | null; // AAAA-MM-DD usado para filtrar, ordenar e agrupar
}

export type GroupMode = "pasta" | "mes" | "nenhum";

import { dueParts } from "./due";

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
  const wd = (tz?: "UTC") =>
    d
      .toLocaleDateString("pt-BR", { weekday: "short", timeZone: tz })
      .replace(".", "");
  return hasTime
    ? `${d.toLocaleDateString("pt-BR")} ${wd()}, ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
    : `${d.toLocaleDateString("pt-BR", { timeZone: "UTC" })} ${wd("UTC")}`;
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

// Situação mostrada no relatório.
export function kindLabel(r: ReportRow): string {
  return r.is_note
    ? "Nota"
    : r.is_event
      ? "Evento"
      : r.completed_at
        ? "Concluída"
        : "Pendente";
}

// Data de referência do item (AAAA-MM-DD): conclusão (concluídas), prazo/data (pendentes e eventos),
// última alteração (notas). Sem prazo => null.
export function refDate(r: ReportRow): string | null {
  if (r.is_note) return r.updated_at ? localDate(new Date(r.updated_at)) : null;
  if (r.completed_at && !r.is_event) return localDate(new Date(r.completed_at));
  if (!r.due_at) return null;
  const d = dueParts(r.due_at, r.due_has_time);
  return `${d.y}-${p2(d.m + 1)}-${p2(d.d)}`;
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export const fmtRef = (ref: string | null | undefined) => {
  if (!ref) return "";
  const wd =
    WEEKDAYS[
      new Date(
        Date.UTC(+ref.slice(0, 4), +ref.slice(5, 7) - 1, +ref.slice(8, 10)),
      ).getUTCDay()
    ];
  return `${ref.slice(8, 10)}/${ref.slice(5, 7)}/${ref.slice(0, 4)} ${wd}`;
};

// Mantém a ordem de entrada (a lista já vem ordenada por data).
export function groupRows(rows: ReportRow[], mode: GroupMode): Group[] {
  if (mode === "nenhum") return [{ label: "", rows }];
  const map = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const key =
      mode === "pasta"
        ? (r.folder_name ?? "Sem pasta")
        : r.ref_date
          ? r.ref_date.slice(0, 7)
          : "~sem-data";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  const keys = [...map.keys()].sort((a, b) =>
    mode === "pasta" ? a.localeCompare(b, "pt-BR") : a.localeCompare(b),
  );
  return keys.map((k) => {
    let label = k;
    if (mode === "mes") {
      if (k === "~sem-data") label = "Sem data";
      else {
        const [y, m] = k.split("-");
        label = `${MONTH_NAMES[Number(m) - 1]} de ${y}`;
      }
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
    "Situação",
    "Data",
    "Título",
    "Pasta",
    "Prioridade",
    "Recorrência",
    "Descrição",
    "Link",
  ];
  const lines = [header.map(csvCell).join(";")];
  for (const r of rows) {
    lines.push(
      [
        kindLabel(r),
        fmtRef(r.ref_date),
        r.title ?? "",
        r.folder_name ?? "",
        r.priority ?? "",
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
