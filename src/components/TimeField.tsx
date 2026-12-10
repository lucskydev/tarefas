// Hora em 24 horas (00–23 : 00–59), independente da configuração do navegador.
const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINS = Array.from({ length: 60 }, (_, i) => pad(i));

export default function TimeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [h, m] = /^\d{2}:\d{2}/.test(value) ? value.split(":") : ["09", "00"];
  return (
    <span className="time24">
      <select
        aria-label="Hora"
        value={h}
        onChange={(e) => onChange(`${e.target.value}:${m}`)}
      >
        {HOURS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      :
      <select
        aria-label="Minutos"
        value={m}
        onChange={(e) => onChange(`${h}:${e.target.value}`)}
      >
        {MINS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </span>
  );
}
