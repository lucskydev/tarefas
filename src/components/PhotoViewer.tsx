import { useEffect, useRef, useState } from "react";
import { IcoMinus } from "./icons";

interface Props {
  url: string;
  name: string;
  onClose: () => void;
  onSave: () => void;
  onShare?: () => void;
}

const MIN = 1;
const MAX = 6;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));

// Foto em tela cheia com zoom (botões, duplo toque e pinça) e rolagem para movimentar.
export default function PhotoViewer({
  url,
  name,
  onClose,
  onSave,
  onShare,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const lastTap = useRef(0);

  // Mantém o ponto central da tela no mesmo lugar ao mudar o zoom.
  function zoomTo(next: number) {
    const el = box.current;
    const n = clamp(next);
    if (!el) return setScale(n);
    const cx = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
    const cy = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
    setScale(n);
    requestAnimationFrame(() => {
      el.scrollLeft = cx * el.scrollWidth - el.clientWidth / 2;
      el.scrollTop = cy * el.scrollHeight - el.clientHeight / 2;
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const dist = (t: React.TouchList) =>
    Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  return (
    <div className="photo-viewer" role="dialog" aria-label={name}>
      <div className="photo-bar">
        <span className="att-name">{name}</span>
        <button
          type="button"
          className="ghost small"
          onClick={() => zoomTo(scale - 0.5)}
          aria-label="Diminuir"
        >
          <IcoMinus />
        </button>
        <button
          type="button"
          className="ghost small"
          onClick={() => setScale(1)}
          aria-label="Tamanho original"
        >
          {Math.round(scale * 100)}%
        </button>
        <button
          type="button"
          className="ghost small"
          onClick={() => zoomTo(scale + 0.5)}
          aria-label="Aumentar"
        >
          +
        </button>
        <button type="button" className="small" onClick={onSave}>
          Salvar
        </button>
        {onShare && (
          <button type="button" className="ghost small" onClick={onShare}>
            Compartilhar
          </button>
        )}
        <button type="button" className="ghost small" onClick={onClose}>
          Fechar
        </button>
      </div>
      <div
        ref={box}
        className="photo-box"
        onTouchStart={(e) => {
          if (e.touches.length === 2)
            pinch.current = { dist: dist(e.touches), scale };
          else if (e.touches.length === 1) {
            const now = Date.now();
            if (now - lastTap.current < 300) zoomTo(scale > 1 ? 1 : 2.5);
            lastTap.current = now;
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinch.current)
            zoomTo(
              pinch.current.scale * (dist(e.touches) / pinch.current.dist),
            );
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) pinch.current = null;
        }}
      >
        <img
          src={url}
          alt={name}
          draggable={false}
          style={
            scale === 1
              ? { maxWidth: "100%", maxHeight: "100%" }
              : {
                  width: `${scale * 100}%`,
                  maxWidth: "none",
                  maxHeight: "none",
                }
          }
        />
      </div>
    </div>
  );
}
