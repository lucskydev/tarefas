// Tema: 'auto' segue o sistema; 'light'/'dark' forçam. Guardado só neste aparelho.
export type Theme = "auto" | "light" | "dark";
const KEY = "tsk-theme";

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  try {
    if (t === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}
