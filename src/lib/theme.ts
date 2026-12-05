// Aparência: sempre tema escuro, com cores, fonte e tamanho personalizáveis. Guardado só neste aparelho.
export interface Settings {
  accent: string; // botões e seleção
  line: string; // contornos
  bg: string; // fundo da tela
  card: string; // fundo das janelas e cartões
  field: string; // fundo de caixas de texto, seleção e marcação
  event: string; // contorno dos eventos
  text: string;
  fontFamily: string;
  fontSize: number; // px
  fontStyle: "normal" | "bold" | "italic";
}

export const DEFAULTS: Settings = {
  accent: "#006482",
  line: "#505050",
  bg: "#141414",
  card: "#232323",
  field: "#464646",
  event: "#c9892b",
  text: "#ffffff",
  fontFamily: "system-ui, sans-serif",
  fontSize: 13,
  fontStyle: "normal",
};

export const FONTS: { label: string; value: string }[] = [
  { label: "Padrão do sistema", value: "system-ui, sans-serif" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Tahoma", value: "Tahoma, Geneva, sans-serif" },
  { label: "Trebuchet", value: '"Trebuchet MS", sans-serif' },
  { label: "Georgia (serifada)", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", Times, serif' },
  {
    label: "Courier (monoespaçada)",
    value: '"Courier New", Courier, monospace',
  },
];

const KEY = "tsk-settings";

// Aceita "#rrggbb", "#rgb", "r,g,b" ou "rgb(r,g,b)"; devolve "#rrggbb" ou null.
export function parseColor(input: string): string | null {
  const s = input.trim().toLowerCase();
  let m = s.match(/^#?([0-9a-f]{6})$/);
  if (m) return `#${m[1]}`;
  m = s.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  m = s.match(
    /^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/,
  );
  if (m) {
    const v = [m[1], m[2], m[3]].map(Number);
    if (v.some((n) => n > 255)) return null;
    return `#${v.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}

export const hexToRgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");

export function getSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* usa o padrão */
  }
  return { ...DEFAULTS };
}

export function applySettings(s: Settings, save = true) {
  const r = document.documentElement;
  r.setAttribute("data-theme", "dark");
  r.style.setProperty("--accent", s.accent);
  r.style.setProperty("--line", s.line);
  r.style.setProperty("--bg", s.bg);
  r.style.setProperty("--card", s.card);
  r.style.setProperty("--field", s.field);
  r.style.setProperty("--event", s.event);
  r.style.setProperty("--text", s.text);
  r.style.setProperty("--ff", s.fontFamily);
  r.style.setProperty("--fs", `${s.fontSize}px`);
  // rem escala junto com o tamanho escolhido (14px = tamanho original).
  r.style.fontSize = `${(s.fontSize * 16) / 14}px`;
  r.style.setProperty("--fw", s.fontStyle === "bold" ? "700" : "400");
  r.style.setProperty("--fst", s.fontStyle === "italic" ? "italic" : "normal");
  if (save) {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* vale só nesta sessão */
    }
  }
}
