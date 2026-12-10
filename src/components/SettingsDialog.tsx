import { useEffect, useState } from "react";
import { connector } from "../lib/powersync-db";
import { formatBytes } from "../lib/files-utils";
import {
  DEFAULTS,
  FONTS,
  applySettings,
  getSettings,
  hexToRgb,
  parseColor,
  type Settings,
} from "../lib/theme";

type ColorKey = "accent" | "line" | "bg" | "card" | "field" | "event" | "text";
const COLORS: { key: ColorKey; label: string; hint: string }[] = [
  {
    key: "accent",
    label: "Cor de destaque",
    hint: "botões, itens selecionados e foco",
  },
  {
    key: "line",
    label: "Contornos",
    hint: "bordas de caixas, cartões e divisórias",
  },
  { key: "bg", label: "Fundo da tela", hint: "" },
  {
    key: "card",
    label: "Fundo das janelas",
    hint: "painel de edição, relatórios e cartões",
  },
  {
    key: "field",
    label: "Fundo dos campos",
    hint: "caixas de texto, seleção e marcação",
  },
  {
    key: "event",
    label: "Contorno dos eventos",
    hint: "cor que circula cada evento na lista",
  },
  { key: "text", label: "Cor do texto", hint: "" },
];

interface Props {
  onClose: () => void;
}

// Aparência: digite a cor como R, G, B (ex.: 102, 127, 192) ou #rrggbb. Aplica na hora e fica guardado neste aparelho.
interface Uso {
  dados_bytes: number;
  arquivos_bytes: number;
  arquivos_qtd: number;
  itens: number;
}

// Versão em execução e espaço usado no Supabase (só por este sistema: tabelas tsk_* e bucket tsk-anexos).
function SystemInfo() {
  const [uso, setUso] = useState<Uso | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let alive = true;
    Promise.resolve(connector.client.rpc("tsk_uso_armazenamento"))
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !data) setErro("indisponível (sem conexão?)");
        else setUso(data as Uso);
      })
      .catch(() => alive && setErro("indisponível (sem conexão?)"));
    return () => {
      alive = false;
    };
  }, []);
  const built = new Date(__BUILD_DATE__).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return (
    <div className="sysinfo">
      <div>
        <strong>Versão {__APP_VERSION__}</strong>
        {__APP_COMMIT__ && <small> · commit {__APP_COMMIT__}</small>}
        <small> · gerada em {built}</small>
      </div>
      <div>
        <strong>Espaço utilizado no servidor</strong>{" "}
        {uso ? (
          <>
            <div>
              Dados (tarefas, pastas, anexos — registros):{" "}
              {formatBytes(uso.dados_bytes)}
            </div>
            <div>
              Arquivos hospedados: {formatBytes(uso.arquivos_bytes)} (
              {uso.arquivos_qtd} arquivo(s))
            </div>
            <div>
              <strong>
                Total: {formatBytes(uso.dados_bytes + uso.arquivos_bytes)}
              </strong>
            </div>
          </>
        ) : (
          <small>{erro || "calculando…"}</small>
        )}
      </div>
    </div>
  );
}

export default function SettingsDialog({ onClose }: Props) {
  const [s, setS] = useState<Settings>(getSettings);
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      COLORS.map((c) => [c.key, hexToRgb(getSettings()[c.key])]),
    ),
  );

  function update(next: Settings) {
    setS(next);
    applySettings(next);
  }

  function setColor(key: ColorKey, text: string) {
    setTexts((t) => ({ ...t, [key]: text }));
    const hex = parseColor(text);
    if (hex) {
      update({ ...s, [key]: hex });
      setHexTexts((t) => ({ ...t, [key]: hex }));
    }
  }

  // Hexadecimal editável: o valor digitado vale assim que for uma cor válida.
  const [hexTexts, setHexTexts] = useState<Record<string, string>>({});
  function setHex(key: ColorKey, text: string) {
    setHexTexts((t) => ({ ...t, [key]: text }));
    const hex = parseColor(text);
    if (hex) {
      update({ ...s, [key]: hex });
      setTexts((t) => ({ ...t, [key]: hexToRgb(hex) }));
    }
  }

  function reset() {
    update({ ...DEFAULTS });
    setTexts(
      Object.fromEntries(COLORS.map((c) => [c.key, hexToRgb(DEFAULTS[c.key])])),
    );
    setHexTexts({});
  }

  const knownFont = FONTS.some((f) => f.value === s.fontFamily);

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="card modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Configurações"
      >
        <div className="inline">
          <strong>Configurações de aparência</strong>
          <span style={{ flex: 1 }} />
          <button className="ghost small" onClick={reset}>
            Restaurar padrão
          </button>
          <button className="small" onClick={onClose}>
            Fechar
          </button>
        </div>

        <SystemInfo />

        <div className="settings-grid" style={{ marginTop: 12 }}>
          {COLORS.map(({ key, label, hint }) => (
            <label key={key}>
              {label}
              <span className="settings-row">
                <input
                  className={parseColor(texts[key]) ? "" : "bad"}
                  value={texts[key]}
                  onChange={(e) => setColor(key, e.target.value)}
                  placeholder="R, G, B  ou  #rrggbb"
                  spellCheck={false}
                />
                <input
                  className={
                    hexTexts[key] && !parseColor(hexTexts[key]) ? "bad" : ""
                  }
                  value={hexTexts[key] ?? s[key]}
                  onChange={(e) => setHex(key, e.target.value)}
                  onBlur={() => setHexTexts((t) => ({ ...t, [key]: s[key] }))}
                  placeholder="#rrggbb"
                  spellCheck={false}
                  aria-label={`${label} em hexadecimal`}
                />
                <input
                  type="color"
                  className="swatch"
                  value={s[key]}
                  onChange={(e) => {
                    setColor(key, e.target.value);
                    setTexts((t) => ({
                      ...t,
                      [key]: hexToRgb(e.target.value),
                    }));
                  }}
                  aria-label={`Escolher ${label}`}
                />
                {hint && <small>{hint}</small>}
              </span>
            </label>
          ))}

          <label>
            Fonte
            <select
              value={knownFont ? s.fontFamily : "custom"}
              onChange={(e) =>
                e.target.value !== "custom" &&
                update({ ...s, fontFamily: e.target.value })
              }
            >
              {FONTS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
              {!knownFont && <option value="custom">Personalizada</option>}
            </select>
          </label>
          <label>
            Outra fonte (nome instalado no aparelho)
            <input
              placeholder="ex.: Calibri"
              onChange={(e) => {
                const v = e.target.value.trim();
                if (v) update({ ...s, fontFamily: `"${v}", sans-serif` });
              }}
            />
          </label>
          <div className="inline">
            <label style={{ flex: 1 }}>
              Estilo
              <select
                value={s.fontStyle}
                onChange={(e) =>
                  update({
                    ...s,
                    fontStyle: e.target.value as Settings["fontStyle"],
                  })
                }
              >
                <option value="normal">Normal</option>
                <option value="bold">Negrito</option>
                <option value="italic">Itálico</option>
              </select>
            </label>
            <label style={{ flex: 1 }}>
              Tamanho ({s.fontSize}px)
              <input
                type="range"
                min={11}
                max={20}
                value={s.fontSize}
                onChange={(e) =>
                  update({ ...s, fontSize: Number(e.target.value) })
                }
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
