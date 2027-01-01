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
  const codes: string[] = [];
  let s = esc(raw).replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${c}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/~~(.+?)~~/g, "<del>$1</del>");
  s = s.replace(/(^|[^*])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
  );
  s = s.replace(
    /(^|[\s(])(https?:\/\/[^\s<)]+)/g,
    '$1<a href="$2" target="_blank" rel="noreferrer noopener">$2</a>',
  );
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
}

const ALIGN = /^::(centro|direita|esquerda) ?/;
const AL_CSS: Record<string, string> = {
  centro: "center",
  direita: "right",
  esquerda: "left",
};
const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ROW = /^\s*\|.*\|\s*$/;
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

export function renderMarkdown(text: string): string {
  const lines = text.replace(/\t/g, "  ").split(/\r?\n/);
  let html = "";
  const stack: { tag: "ul" | "ol"; indent: number }[] = [];
  let para: string[] = [];
  let paraAl: (string | null)[] = [];
  let al: string | null = null;
  const alStyle = (extra = "") => {
    const st = (al ? `text-align:${al};` : "") + extra;
    return st ? ` style="${st}"` : "";
  };
  const flushPara = () => {
    para.forEach((l, i) => {
      const n = l.match(/^ */)![0].length;
      const a = paraAl[i];
      const st =
        (a ? `text-align:${a};` : "") + (n ? `padding-left:${n * 0.6}em` : "");
      html += `<div class="ln"${st ? ` style="${st}"` : ""}>${inline(l.trim())}</div>`;
    });
    para = [];
    paraAl = [];
  };
  const closeTo = (indent: number) => {
    while (stack.length && stack[stack.length - 1].indent > indent)
      html += `</li></${stack.pop()!.tag}>`;
  };
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    al = null;
    const am = line.match(ALIGN);
    if (am) {
      al = AL_CSS[am[1]];
      line = line.slice(am[0].length);
    }
    if (RULE.test(line)) {
      flushPara();
      closeTo(-1);
      html += "<hr>";
      continue;
    }
    if (ROW.test(line) && i + 1 < lines.length && SEP.test(lines[i + 1])) {
      flushPara();
      closeTo(-1);
      html +=
        "<table><thead><tr>" +
        cells(line)
          .map((c) => `<th>${inline(c)}</th>`)
          .join("") +
        "</tr></thead><tbody>";
      i += 2;
      for (; i < lines.length && ROW.test(lines[i]); i++)
        html +=
          "<tr>" +
          cells(lines[i])
            .map((c) => `<td>${inline(c)}</td>`)
            .join("") +
          "</tr>";
      html += "</tbody></table>";
      i--;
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
      const task = m[3].match(/^\[( |x|X)\]\s+(.*)$/);
      html += task
        ? `<li class="check">${task[1] === " " ? "&#9744;" : "&#9745;"} ${inline(task[2])}`
        : `<li>${inline(m[3])}`;
      continue;
    }
    closeTo(-1);
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const q = line.match(/^\s*>\s?(.*)$/);
    if (h) {
      flushPara();
      html += `<h${h[1].length + 1} class="md-h"${alStyle()}>${inline(h[2])}</h${h[1].length + 1}>`;
    } else if (q) {
      flushPara();
      html += `<blockquote${alStyle()}>${inline(q[1])}</blockquote>`;
    } else if (!line.trim()) {
      flushPara();
      html += '<div class="ln gap"></div>';
    } else {
      para.push(line);
      paraAl.push(al);
    }
  }
  flushPara();
  closeTo(-1);
  return html;
}

// Primeira linha útil como texto simples (para a lista de tarefas): sem marcadores e sem linhas separadoras.
export function plainFirstLine(text: string | null | undefined): string {
  for (const raw0 of (text ?? "").split(/\r?\n/)) {
    const raw = raw0.replace(ALIGN, "");
    if (!raw.trim() || RULE.test(raw)) continue;
    return raw
      .replace(/^\s*([-*+]|\d+\.)\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/^#{1,3}\s+/, "")
      .replace(/^\s*\|(.*)\|\s*$/, (_, c: string) =>
        c
          .split("|")
          .map((x) => x.trim())
          .filter(Boolean)
          .join(" · "),
      )
      .replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/g, "$1")
      .replace(/^\s*>\s?/, "")
      .replace(/~~(.+?)~~/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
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

export const toggleBold = (v: string, s: number, e: number) =>
  toggleWrap("**")(v, s, e);
export const toggleItalic = (v: string, s: number, e: number) =>
  toggleWrap("*")(v, s, e);
export const toggleStrike = (v: string, s: number, e: number) =>
  toggleWrap("~~")(v, s, e);
export const toggleCode = (v: string, s: number, e: number) =>
  toggleWrap("`")(v, s, e);

const toggleWrap =
  (mk: string) =>
  (v: string, start: number, end: number): Edit => {
    const n = mk.length;
    const sel = v.slice(start, end);
    if (v.slice(start - n, start) === mk && v.slice(end, end + n) === mk)
      return {
        value: v.slice(0, start - n) + sel + v.slice(end + n),
        start: start - n,
        end: end - n,
      };
    if (sel.startsWith(mk) && sel.endsWith(mk) && sel.length >= 2 * n) {
      const inner = sel.slice(n, -n);
      return {
        value: v.slice(0, start) + inner + v.slice(end),
        start,
        end: start + inner.length,
      };
    }
    return {
      value: `${v.slice(0, start)}${mk}${sel}${mk}${v.slice(end)}`,
      start: start + n,
      end: end + n,
    };
  };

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

// Título: nível 0 = texto normal, 1..3 = #, ##, ###
export function setHeading(level: number) {
  return (v: string, start: number, end: number): Edit =>
    mapLines(v, start, end, (l) => {
      const t = l.replace(/^(\s*)#{1,3}\s+/, "$1");
      return level && t.trim()
        ? t.replace(/^(\s*)/, `$1${"#".repeat(level)} `)
        : t;
    });
}

export function toggleQuote(v: string, start: number, end: number): Edit {
  const [a, b] = lineRange(v, start, end);
  const all = v
    .slice(a, b)
    .split("\n")
    .every((l) => /^\s*>\s?/.test(l) || !l.trim());
  return mapLines(v, start, end, (l) =>
    all ? l.replace(/^(\s*)>\s?/, "$1") : l.trim() ? "> " + l : l,
  );
}

export function toggleOrdered(v: string, start: number, end: number): Edit {
  const [a, b] = lineRange(v, start, end);
  const all = v
    .slice(a, b)
    .split("\n")
    .every((l) => /^\s*\d+\.\s/.test(l) || !l.trim());
  let n = 0;
  return mapLines(v, start, end, (l) =>
    all
      ? l.replace(/^(\s*)\d+\.\s/, "$1")
      : l.trim()
        ? `${++n}. ` + l.replace(/^(\s*)(?:[-*+]|\d+\.)\s/, "$1")
        : l,
  );
}

export function insertTable(v: string, start: number, end: number): Edit {
  const t =
    "| Coluna 1 | Coluna 2 | Coluna 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n";
  const [a] = lineRange(v, start, end);
  const pre = a > 0 && v[a - 1] !== "\n" ? "\n" : "";
  const value = v.slice(0, a) + pre + t + v.slice(a);
  const s0 = a + pre.length + 2;
  return { value, start: s0, end: s0 + 8 };
}

export function insertLink(v: string, start: number, end: number): Edit {
  const sel = v.slice(start, end) || "texto";
  const ins = `[${sel}](https://)`;
  const s0 = start + sel.length + 3;
  return {
    value: v.slice(0, start) + ins + v.slice(end),
    start: s0,
    end: s0 + 8,
  };
}

// Alinhamento da linha: prefixo ::centro / ::direita (esquerda = sem prefixo)
export function setAlign(kind: "esquerda" | "centro" | "direita") {
  return (v: string, start: number, end: number): Edit =>
    mapLines(v, start, end, (l) => {
      const t = l.replace(ALIGN, "");
      return kind === "esquerda" || !t.trim() ? t : `::${kind} ${t}`;
    });
}
