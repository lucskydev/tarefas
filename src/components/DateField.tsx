import { useEffect, useRef, useState } from "react";
import { IcoCalendar } from "./icons";

// Campo de data no padrão brasileiro (dd/mm/aaaa). O valor de entrada/saída é AAAA-MM-DD ('' = sem data).
// O <input type="date"> nativo segue o idioma do navegador e não dá para forçar o formato,
// por isso o texto é digitado/mostrado aqui e o calendário nativo abre pelo botão 📅.
const toBr = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

function parseBr(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d)
    return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function mask(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export default function DateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (iso: string) => void;
}) {
  const [text, setText] = useState(toBr(value));
  const textRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  // Mudança vinda de fora (botões Hoje/Amanhã/Sem prazo, calendário): atualiza o texto.
  useEffect(() => {
    setText((t) => (parseBr(t) === value || (!value && !t) ? t : toBr(value)));
  }, [value]);

  // Texto incompleto/inválido impede salvar, com aviso do próprio navegador.
  useEffect(() => {
    const ok = text === "" || parseBr(text) !== null;
    textRef.current?.setCustomValidity(
      ok ? "" : "Use o formato dd/mm/aaaa com uma data válida.",
    );
  }, [text]);

  function edit(raw: string) {
    const t = mask(raw);
    setText(t);
    if (t === "") onChange("");
    else {
      const iso = parseBr(t);
      if (iso) onChange(iso);
    }
  }

  return (
    <span className="datefield">
      <input
        ref={textRef}
        inputMode="numeric"
        placeholder="dd/mm/aaaa"
        value={text}
        onChange={(e) => edit(e.target.value)}
        maxLength={10}
        aria-label="Data do prazo (dia/mês/ano)"
      />
      <button
        type="button"
        className="ghost small"
        title="Abrir calendário"
        aria-label="Abrir calendário"
        onClick={() => {
          const el = pickerRef.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
            el.click();
          }
        }}
      >
        <IcoCalendar />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className="datefield-native"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}
