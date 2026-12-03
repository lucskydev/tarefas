// Texto e cor do prazo, iguais na lista, no app Android e no widget.
//   ontem -> "Ontem" (vermelho) · hoje -> "Hoje" (azul) · amanhã -> "Amanhã" (cinza)
//   outras datas -> dd/mm/aa (vermelho se já passou, cinza se for futura)
export type DueTone = 'overdue' | 'today' | 'normal';

export interface DueInfo {
  text: string;
  tone: DueTone;
  /** dias em relação a hoje: -1 ontem, 0 hoje, 1 amanhã */
  diff: number;
}

export function dueInfo(iso: string | null, hasTime: number | null, completed = false): DueInfo | null {
  if (!iso) return null;
  const d = new Date(iso);
  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - startToday.getTime()) / 86_400_000);

  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const label = diff === -1 ? 'Ontem' : diff === 0 ? 'Hoje' : diff === 1 ? 'Amanhã' : `${dd}/${mm}/${yy}`;
  const time = hasTime ? `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';

  const tone: DueTone = completed ? 'normal' : diff < 0 ? 'overdue' : diff === 0 ? 'today' : 'normal';
  return { text: label + time, tone, diff };
}

// Bloco do prazo, para separar visualmente a lista: ontem, hoje, amanhã, outras datas e sem data.
export function dueGroup(info: DueInfo | null): string {
  if (!info) return 'sem-data';
  return info.diff === -1 ? 'ontem' : info.diff === 0 ? 'hoje' : info.diff === 1 ? 'amanha' : 'outras';
}
