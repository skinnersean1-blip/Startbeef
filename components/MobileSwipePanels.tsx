"use client";

import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";

type Panel = "beefs" | "board";

const SWIPE_MIN_PX = 60;

// True when the touch began inside something that scrolls sideways itself (e.g. the category chips),
// or in a text field, so those gestures keep working instead of switching panels.
function startsInHorizontalScroller(target: EventTarget | null) {
  let el = target as HTMLElement | null;
  while (el && el !== document.body) {
    if (el.matches("input, textarea, select, [contenteditable='true']")) return true;
    const overflowX = getComputedStyle(el).overflowX;
    if ((overflowX === "auto" || overflowX === "scroll") && el.scrollWidth > el.clientWidth) return true;
    el = el.parentElement;
  }
  return false;
}

// On desktop, shows both columns side by side. On phones, shows one at a time: swipe left for the
// message board, right for beefs, or tap the tabs.
export function MobileSwipePanels({
  left,
  right,
  leftClassName = "",
  rightClassName = "",
}: {
  left: ReactNode;
  right: ReactNode;
  leftClassName?: string;
  rightClassName?: string;
}) {
  const [active, setActive] = useState<Panel>("beefs");
  // The hidden panel collapses once the slide finishes, so the page isn't as tall as the longer panel.
  const [settled, setSettled] = useState(true);
  const touchStart = useRef<{ x: number; y: number; ignore: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const show = (panel: Panel) => {
    if (panel === active) return;
    setSettled(false);
    setActive(panel);
    // Bring the top of the panels into view if the user had scrolled far down the other one.
    const top = rootRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Fallback in case transitionend doesn't fire (e.g. reduced motion).
  useEffect(() => {
    if (settled) return;
    const t = setTimeout(() => setSettled(true), 400);
    return () => clearTimeout(t);
  }, [settled]);

  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY, ignore: startsInHorizontalScroller(e.target) };
  };

  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || start.ignore) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    show(dx < 0 ? "board" : "beefs");
  };

  const hiddenClass = "max-lg:h-0 max-lg:overflow-hidden";
  const tab = (panel: Panel, label: string) => (
    <button
      type="button"
      onClick={() => show(panel)}
      aria-pressed={active === panel}
      className={`flex-1 py-3 text-xs font-bold tracking-widest border-b-2 transition-colors ${
        active === panel ? "text-beef-gold border-beef-gold" : "text-beef-text-muted border-beef-border/40"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div ref={rootRef} className="scroll-mt-2">
      <div className="lg:hidden flex mb-6 sticky top-0 z-20 bg-beef-bg">
        {tab("beefs", "BEEFS")}
        {tab("board", "MESSAGE BOARD")}
      </div>

      <div className="max-lg:overflow-hidden" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div
          onTransitionEnd={(e) => e.target === e.currentTarget && setSettled(true)}
          className={`flex items-start max-lg:w-[200%] max-lg:transition-transform max-lg:duration-300 max-lg:ease-out lg:gap-8 ${
            active === "board" ? "max-lg:-translate-x-1/2" : ""
          }`}
        >
          <div className={`max-lg:w-1/2 max-lg:px-px ${leftClassName} ${settled && active !== "beefs" ? hiddenClass : ""}`}>
            {left}
          </div>
          <div className={`max-lg:w-1/2 max-lg:px-px ${rightClassName} ${settled && active !== "board" ? hiddenClass : ""}`}>
            {right}
          </div>
        </div>
      </div>
    </div>
  );
}
