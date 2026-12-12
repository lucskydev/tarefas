import { useEffect, useRef, useState } from "react";
import { isNative } from "../lib/native-files";
import {
  continueList,
  indentLines,
  insertLink,
  insertRule,
  insertTable,
  outdentLines,
  renderMarkdown,
  setAlign,
  setHeading,
  toggleBold,
  toggleBullet,
  toggleCode,
  toggleItalic,
  toggleOrdered,
  toggleQuote,
  toggleStrike,
  type Edit,
} from "../lib/markdown";
import {
  IcoBullet,
  IcoCode,
  IcoEdit,
  IcoIndent,
  IcoItalic,
  IcoLinkMd,
  IcoOrdered,
  IcoOutdent,
  IcoQuote,
  IcoRule,
  IcoStrike,
  IcoTable,
  IcoAlignL,
  IcoAlignC,
  IcoAlignR,
  IcoSmile,
} from "./icons";

const EMOJIS = (
  "😀 😃 😄 😁 😅 😂 🙂 😉 😊 😍 😘 😎 🤔 😐 😴 😢 😭 😡 👍 👎 👏 🙏 💪 👌 ✌️ 👋 ❤️ 💔 ⭐ 🔥 ✨ 🎉 🎂 🎁 🎈 " +
  "✅ ❌ ⚠️ ❗ ❓ 💡 📌 📍 📎 📅 ⏰ 📞 ✉️ 📝 📖 📚 🔗 🔒 💰 💳 🛒 🏠 🚗 ✈️ 🍽️ ☕ 🍎 🏥 💊 🎓 💼 📈 ➡️ ⬆️ ⬇️"
).split(" ");

interface Props {
  value: string;
  onChange: (v: string) => void;
}

// Descrição: sempre exibida formatada; o botão de edição abre uma janela com as opções de formatação.
export default function DescriptionField({ value, onChange }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  function apply(fn: (v: string, s: number, e: number) => Edit) {
    const el = ref.current;
    if (!el) return;
    const r = fn(el.value, el.selectionStart, el.selectionEnd);
    onChange(r.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.start, r.end);
    });
    setMenu(null);
  }

  function addEmoji(em: string) {
    apply((v, s, e) => ({
      value: v.slice(0, s) + em + v.slice(e),
      start: s + em.length,
      end: s + em.length,
    }));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      apply(toggleBold);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
      apply(toggleItalic);
    } else if (e.key === "Tab") {
      e.preventDefault();
      apply(e.shiftKey ? outdentLines : indentLines);
    } else if (
      e.key === "Enter" &&
      !e.shiftKey &&
      el.selectionStart === el.selectionEnd
    ) {
      const r = continueList(el.value, el.selectionStart);
      if (r) {
        e.preventDefault();
        onChange(r.value);
        requestAnimationFrame(() => el.setSelectionRange(r.start, r.end));
      }
    }
  }

  const A = (
    label: string,
    icon: React.ReactNode,
    fn: (v: string, s: number, e: number) => Edit,
  ) => ({
    label,
    icon,
    run: () => apply(fn),
  });
  const actions = [
    A("Negrito (Ctrl+B)", <b>B</b>, toggleBold),
    A("Itálico (Ctrl+I)", <IcoItalic />, toggleItalic),
    A("Tachado", <IcoStrike />, toggleStrike),
    A("Código", <IcoCode />, toggleCode),
    A("Alinhar à esquerda", <IcoAlignL />, setAlign("esquerda")),
    A("Centralizar", <IcoAlignC />, setAlign("centro")),
    A("Alinhar à direita", <IcoAlignR />, setAlign("direita")),
    A("Citação", <IcoQuote />, toggleQuote),
    A("Lista com marcadores", <IcoBullet />, toggleBullet),
    A("Lista numerada", <IcoOrdered />, toggleOrdered),
    A("Aumentar recuo (Tab)", <IcoIndent />, indentLines),
    A("Diminuir recuo (Shift+Tab)", <IcoOutdent />, outdentLines),
    A("Linha separadora", <IcoRule />, insertRule),
    A("Tabela", <IcoTable />, insertTable),
    A("Link", <IcoLinkMd />, insertLink),
  ];
  const sizes = [
    A("Título grande", <b>H1</b>, setHeading(1)),
    A("Título médio", <b>H2</b>, setHeading(2)),
    A("Pequeno título", <b>H3</b>, setHeading(3)),
    A("Texto normal", <span>T</span>, setHeading(0)),
  ];

  return (
    <div className="desc-label">
      <div className="desc-toolbar">
        <span>Descrição</span>
        <span className="spacer" />
        <button
          type="button"
          className="ghost icon-btn"
          title="Editar descrição"
          aria-label="Editar descrição"
          onClick={() => setOpen(true)}
        >
          <IcoEdit />
        </button>
      </div>
      <div
        className="desc-area md-view"
        dangerouslySetInnerHTML={{
          __html:
            renderMarkdown(value) || "<p class='hint'>(sem descrição)</p>",
        }}
      />
      {open && (
        <div
          className="overlay desc-overlay"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div
            className="modal card desc-modal"
            role="dialog"
            aria-label="Editar descrição"
          >
            <div className="desc-toolbar">
              <strong>Editar descrição</strong>
              <span className="spacer" />
              <button type="button" onClick={() => setOpen(false)}>
                Fechar
              </button>
            </div>
            <div className="desc-toolbar">
              <select
                className="md-size"
                aria-label="Tamanho do texto"
                value=""
                onChange={(e) =>
                  e.target.value !== "" && apply(setHeading(+e.target.value))
                }
              >
                <option value="">Tamanho</option>
                <option value="0">Normal</option>
                <option value="3">Pequeno título</option>
                <option value="2">Título médio</option>
                <option value="1">Título grande</option>
              </select>
              {actions.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  className="ghost icon-btn"
                  title={a.label}
                  aria-label={a.label}
                  onClick={a.run}
                >
                  {a.icon}
                </button>
              ))}
              <button
                type="button"
                className={`ghost icon-btn ${emoji ? "on" : ""}`}
                title="Inserir emoji"
                aria-label="Inserir emoji"
                onClick={() => setEmoji((x) => !x)}
              >
                <IcoSmile />
              </button>
            </div>
            {emoji && (
              <div className="emoji-grid">
                {EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className="ghost"
                    onClick={() => addEmoji(em)}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
            <textarea
              ref={ref}
              className="desc-edit"
              autoFocus
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKeyDown}
              onContextMenu={(e) => {
                // Shift + botão direito, ou toque longo no celular: menu nativo (copiar/recortar/colar)
                if (
                  e.shiftKey ||
                  isNative ||
                  window.matchMedia("(pointer: coarse)").matches
                )
                  return;
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY });
              }}
              placeholder="Use **negrito**, # título, - listas, | tabela |, --- linha (ou os botões / botão direito)"
            />
            <small className="hint">
              Esc ou Fechar volta para a visualização formatada.
            </small>
          </div>
        </div>
      )}
      {menu && (
        <>
          <div
            className="ctx-backdrop"
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div
            className="ctx-menu"
            style={{ left: menu.x, top: menu.y }}
            role="menu"
          >
            {[...sizes, ...actions].map((a) => (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                onClick={a.run}
              >
                <span className="ctx-ico">{a.icon}</span> {a.label}
              </button>
            ))}
            <small>Shift + botão direito: menu do navegador</small>
          </div>
        </>
      )}
    </div>
  );
}
