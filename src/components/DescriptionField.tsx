import { useRef, useState } from "react";
import {
  continueList,
  indentLines,
  insertRule,
  outdentLines,
  renderMarkdown,
  insertLink,
  insertTable,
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
  IcoItalic,
  IcoLinkMd,
  IcoOrdered,
  IcoQuote,
  IcoStrike,
  IcoTable,
  IcoIndent,
  IcoOutdent,
  IcoRule,
  IcoPreview,
  IcoEdit,
} from "./icons";

interface Props {
  value: string;
  onChange: (v: string) => void;
}

// Descrição com formatação básica: botões, atalhos (Ctrl+B, Tab/Shift+Tab recuo), códigos Markdown e
// menu do botão direito. O texto guardado é texto puro com códigos Markdown.
export default function DescriptionField({ value, onChange }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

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

  const actions: { label: string; icon: React.ReactNode; run: () => void }[] = [
    { label: "Negrito (Ctrl+B)", icon: <b>B</b>, run: () => apply(toggleBold) },
    {
      label: "Itálico (Ctrl+I)",
      icon: <IcoItalic />,
      run: () => apply(toggleItalic),
    },
    { label: "Tachado", icon: <IcoStrike />, run: () => apply(toggleStrike) },
    { label: "Código", icon: <IcoCode />, run: () => apply(toggleCode) },
    { label: "Citação", icon: <IcoQuote />, run: () => apply(toggleQuote) },
    {
      label: "Lista numerada",
      icon: <IcoOrdered />,
      run: () => apply(toggleOrdered),
    },
    { label: "Tabela", icon: <IcoTable />, run: () => apply(insertTable) },
    { label: "Link", icon: <IcoLinkMd />, run: () => apply(insertLink) },
    {
      label: "Lista com marcadores",
      icon: <IcoBullet />,
      run: () => apply(toggleBullet),
    },
    {
      label: "Aumentar recuo (Tab)",
      icon: <IcoIndent />,
      run: () => apply(indentLines),
    },
    {
      label: "Diminuir recuo (Shift+Tab)",
      icon: <IcoOutdent />,
      run: () => apply(outdentLines),
    },
    {
      label: "Linha separadora",
      icon: <IcoRule />,
      run: () => apply(insertRule),
    },
  ];

  return (
    <div className="desc-label">
      <div className="desc-toolbar">
        <span>Descrição</span>
        <span className="spacer" />
        {!preview && (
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
        )}
        {!preview &&
          actions.map((a) => (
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
          className={`ghost icon-btn ${preview ? "on" : ""}`}
          title={preview ? "Voltar a editar" : "Ver formatado"}
          aria-label={preview ? "Voltar a editar" : "Ver formatado"}
          onClick={() => setPreview((p) => !p)}
        >
          {preview ? <IcoEdit /> : <IcoPreview />}
        </button>
      </div>
      {preview ? (
        <div
          className="desc-area md-view"
          dangerouslySetInnerHTML={{
            __html:
              renderMarkdown(value) || "<p class='hint'>(sem descrição)</p>",
          }}
        />
      ) : (
        <textarea
          ref={ref}
          className="desc-area"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onContextMenu={(e) => {
            e.preventDefault(); // Shift + botão direito abre o menu do navegador
            if (e.shiftKey) return;
            setMenu({ x: e.clientX, y: e.clientY });
          }}
          placeholder="Use **negrito**, # título, - listas, | tabela |, --- linha (ou os botões / botão direito)"
        />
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
            {[
              {
                label: "Título grande",
                icon: <b>H1</b>,
                run: () => apply(setHeading(1)),
              },
              {
                label: "Título médio",
                icon: <b>H2</b>,
                run: () => apply(setHeading(2)),
              },
              {
                label: "Pequeno título",
                icon: <b>H3</b>,
                run: () => apply(setHeading(3)),
              },
              {
                label: "Texto normal",
                icon: <span>T</span>,
                run: () => apply(setHeading(0)),
              },
              ...actions,
            ].map((a) => (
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
