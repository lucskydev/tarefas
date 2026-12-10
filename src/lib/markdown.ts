// Formatação básica da descrição, em texto com códigos estilo Markdown (o texto guardado continua sendo texto puro):
//   **negrito**   *itálico*   - item / * item / 1. item (recuo de 2 espaços = sublista)   --- (linha horizontal)   # título
// Renderização segura: todo o texto é escapado antes; só links http(s) viram <a>.

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function inline(raw: string): string {
  let s = esc(raw);
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noreferrer noopener">$1</a>',
  );
  return s;
}

const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

export function renderMarkdown(text: string): string {
  const lines = text.replace(/\t/g, "  ").split(/\r?\n/);
  let html = "";
  const stack: { tag: "ul" | "ol"; indent: number }[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) html += `<p>${para.map(inline).join("<br>")}</p>`;
    para = [];
  };
  const closeTo = (indent: number) => {
    while (stack.length && stack[stack.length - 1].indent > indent)
      html += `</li></${stack.pop()!.tag}>`;
  };
  for (const line of lines) {
    if (RULE.test(line)) {
      flushPara();
      closeTo(-1);
      html += "<hr>";
      continue;
    }
    const m = line.match(LIST);
    if (m) {
      flushPara();
      const indent = m[1].length;
      const tag = /\d/.test(m[2]) ? "ol" : "ul";
      closeTo(indent);
      const top = stack[stack.length - 1];
      if (top && top.indent === indent) html += "</li>";
      else {
        html += `<${tag}>`;
        stack.push({ tag, indent });
      }
      html += `<li>${inline(m[3])}`;
      continue;
    }
    closeTo(-1);
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      flushPara();
      html += `<h4>${inline(h[2])}</h4>`;
    } else if (!line.trim()) flushPara();
    else para.push(line);
  }
  flushPara();
  closeTo(-1);
  return html;
}

// Primeira linha útil como texto simples (para a lista de tarefas): sem marcadores e sem linhas separadoras.
export function plainFirstLine(text: string | null | undefined): string {
  for (const raw of (text ?? "").split(/\r?\n/)) {
    if (!raw.trim() || RULE.test(raw)) continue;
    return raw
      .replace(/^\s*([-*+]|\d+\.)\s+/, "")
      .replace(/^#{1,3}\s+/, "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/(^|[^*])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, "$1$2")
      .trim();
  }
  return "";
}

// ---- Edição no <textarea>: cada função devolve o novo texto e a nova seleção ----
export interface Edit {
  value: string;
  start: number;
  end: number;
}

function lineRange(v: string, start: number, end: number): [number, number] {
  const a = v.lastIndexOf("\n", start - 1) + 1;
  let b = v.indexOf("\n", end);
  if (b === -1) b = v.length;
  return [a, b];
}

function mapLines(
  v: string,
  start: number,
  end: number,
  fn: (l: string) => string,
): Edit {
  const [a, b] = lineRange(v, start, end);
  const block = v.slice(a, b).split("\n").map(fn).join("\n");
  return {
    value: v.slice(0, a) + block + v.slice(b),
    start: a,
    end: a + block.length,
  };
}

export function toggleBold(v: string, start: number, end: number): Edit {
  const sel = v.slice(start, end);
  if (v.slice(start - 2, start) === "**" && v.slice(end, end + 2) === "**")
    return {
      value: v.slice(0, start - 2) + sel + v.slice(end + 2),
      start: start - 2,
      end: end - 2,
    };
  if (sel.startsWith("**") && sel.endsWith("**") && sel.length >= 4) {
    const inner = sel.slice(2, -2);
    return {
      value: v.slice(0, start) + inner + v.slice(end),
      start,
      end: start + inner.length,
    };
  }
  return {
    value: `${v.slice(0, start)}**${sel}**${v.slice(end)}`,
    start: start + 2,
    end: end + 2,
  };
}

export function toggleBullet(v: string, start: number, end: number): Edit {
  const [a, b] = lineRange(v, start, end);
  const lines = v.slice(a, b).split("\n");
  const allBullets = lines.every((l) => /^\s*[-*+]\s/.test(l) || !l.trim());
  return mapLines(v, start, end, (l) =>
    allBullets
      ? l.replace(/^(\s*)[-*+]\s/, "$1")
      : l.trim()
        ? l.replace(/^(\s*)(?:[-*+]\s)?/, "$1- ")
        : l,
  );
}

export const indentLines = (v: string, s: number, e: number) =>
  mapLines(v, s, e, (l) => (l.trim() ? "  " + l : l));
export const outdentLines = (v: string, s: number, e: number) =>
  mapLines(v, s, e, (l) => l.replace(/^( {1,2}|\t)/, ""));

export function insertRule(v: string, start: number, end: number): Edit {
  const [, b] = lineRange(v, start, end);
  const ins = "\n---\n";
  const value = v.slice(0, b) + ins + v.slice(b);
  return { value, start: b + ins.length, end: b + ins.length };
}

// Enter dentro de uma lista continua a lista; em item vazio, encerra a lista.
export function continueList(v: string, pos: number): Edit | null {
  const a = v.lastIndexOf("\n", pos - 1) + 1;
  const line = v.slice(a, pos);
  const m = line.match(/^(\s*)([-*+]|\d+\.)\s(.*)$/);
  if (!m) return null;
  if (!m[3].trim()) {
    const value = v.slice(0, a) + v.slice(pos);
    return { value, start: a, end: a };
  }
  const marker = /\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}.` : m[2];
  const ins = `\n${m[1]}${marker} `;
  return {
    value: v.slice(0, pos) + ins + v.slice(pos),
    start: pos + ins.length,
    end: pos + ins.length,
  };
}
