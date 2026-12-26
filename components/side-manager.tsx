"use client";
import { useState, useEffect, useRef } from "react";
import { Bird } from "./bird";
type Side = {
  id: string;
  name: string;
  paletteKey?: string | null;
  color: string;
  position: number;
  isEnabled: number;
};
export function SideManager({
  sides,
  onChange,
  onClose,
  onError,
}: {
  sides: Side[];
  onChange: (sides: Side[]) => void;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => before?.focus();
  }, []);
  const [selected, setSelected] = useState(sides.find((s) => s.isEnabled)?.id),
    [busy, setBusy] = useState(false);
  const side = sides.find((s) => s.id === selected);
  const index = sides.findIndex((s) => s.id === selected);
  async function save(patch: { name?: string; isEnabled?: boolean }) {
    if (!side) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/sides/${side.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      onChange(sides.map((s) => (s.id === side.id ? data : s)));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function move(delta: number) {
    const next = [...sides];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    setBusy(true);
    try {
      const r = await fetch("/api/sides/order", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order: next.map((s) => s.id) }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      onChange(data);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={panel}
        className="side-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sides-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Tab") {
            const controls = [
              ...e.currentTarget.querySelectorAll<HTMLElement>(
                "button:not(:disabled),input,a[href]",
              ),
            ];
            const first = controls[0],
              last = controls.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <h2 id="sides-title">Your sides</h2>
          <button aria-label="Close sides" onClick={onClose}>
            ×
          </button>
        </div>
        {[true, false].map((enabled) => (
          <section key={String(enabled)}>
            <h3>
              {enabled ? "In your rail" : "Away"} ·{" "}
              {sides.filter((s) => Boolean(s.isEnabled) === enabled).length}
            </h3>
            <div className="sides-grid">
              {sides
                .filter((s) => Boolean(s.isEnabled) === enabled)
                .map((s) => (
                  <button
                    className={`side-choice ${selected === s.id ? "selected" : ""}`}
                    aria-pressed={selected === s.id}
                    key={s.id}
                    onClick={() => setSelected(s.id)}
                  >
                    <Bird side={s} />
                    <span>{s.name}</span>
                  </button>
                ))}
            </div>
          </section>
        ))}
        {side && (
          <section className="side-editor" key={side.id}>
            <h3>
              <Bird side={side} />
              {side.name} · {side.paletteKey}
            </h3>
            <label>
              Name (blank goes back to {side.paletteKey})
              <input
                aria-label="Side name"
                defaultValue={side.name}
                maxLength={24}
                onBlur={(e) => {
                  if (e.target.value !== side.name)
                    void save({ name: e.target.value });
                }}
              />
            </label>
            <div className="row">
              <button
                disabled={busy || index <= 0}
                onClick={() => void move(-1)}
              >
                Move earlier
              </button>
              <button
                disabled={busy || index >= sides.length - 1}
                onClick={() => void move(1)}
              >
                Move later
              </button>
            </div>
            <button
              disabled={busy}
              onClick={() => void save({ isEnabled: !side.isEnabled })}
            >
              {side.isEnabled ? "Send away" : "Add to rail"}
            </button>
          </section>
        )}
      </section>
    </div>
  );
}
