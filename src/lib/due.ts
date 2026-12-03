// Texto e cor do prazo, iguais na lista, no app Android e no widget.
//   ontem -> "Ontem" (vermelho) · hoje -> "Hoje" (azul) · amanhã -> "Amanhã" (cinza)
//   outras datas -> dd/mm/aa (vermelho se já passou, cinza se for futura)
export type DueTone = "overdue" | "today" | "normal";

export interface DueInfo {
  text: string;
  tone: DueTone;
  /** dias em relação a hoje: -1 ontem, 0 hoje, 1 amanhã */
  diff: number;
}

// Prazo SEM hora é uma data de calendário, igual em qualquer fuso (o celular em Brasília e o computador em UTC
// precisam ver o mesmo dia). Por isso é guardado como meia-noite UTC e lido pelas partes UTC.
// Prazo COM hora é um instante real e é mostrado no fuso do aparelho.
export function dueParts(
  iso: string,
  hasTime: number | null,
): { y: number; m: number; d: number; hh: number; mm: number } {
  const x = new Date(iso);
  return hasTime
    ? {
        y: x.getFullYear(),
        m: x.getMonth(),
        d: x.getDate(),
        hh: x.getHours(),
        mm: x.getMinutes(),
      }
    : {
        y: x.getUTCFullYear(),
        m: x.getUTCMonth(),
        d: x.getUTCDate(),
        hh: 0,
        mm: 0,
      };
}

// Data local de hoje + n dias, como AAAA-MM-DD.
export function localDateStr(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function dueInfo(
  iso: string | null,
  hasTime: number | null,
  completed = false,
): DueInfo | null {
  if (!iso) return null;
  const { y, m, d, hh, mm } = dueParts(iso, hasTime);
  const now = new Date();
  const diff = Math.round(
    (Date.UTC(y, m, d) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      86_400_000,
  );

  const p = (n: number) => String(n).padStart(2, "0");
  const label =
    diff === -1
      ? "Ontem"
      : diff === 0
        ? "Hoje"
        : diff === 1
          ? "Amanhã"
          : `${p(d)}/${p(m + 1)}/${String(y).slice(-2)}`;
  const time = hasTime ? `, ${p(hh)}:${p(mm)}` : "";

  const tone: DueTone = completed
    ? "normal"
    : diff < 0
      ? "overdue"
      : diff === 0
        ? "today"
        : "normal";
  return { text: label + time, tone, diff };
}

// Bloco do prazo, para separar visualmente a lista: ontem, hoje, amanhã, outras datas e sem data.
export function dueGroup(info: DueInfo | null): string {
  if (!info) return "sem-data";
  return info.diff === -1
    ? "ontem"
    : info.diff === 0
      ? "hoje"
      : info.diff === 1
        ? "amanha"
        : "outras";
}
