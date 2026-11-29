import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { HelpCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export interface HelpTipProps {
  topic: string;
  text: string;
  delayMs?: number;
}

/**
 * Accessible contextual "?" help trigger (toggletip pattern / WCAG 1.4.13):
 * opens after 3000ms on pointer hover or focus, toggles immediately on click/Enter,
 * remains hoverable, and dismisses cleanly on Escape or outside click.
 */
export function HelpTip({ topic, text, delayMs = 3000 }: HelpTipProps) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const isOpen = pinned || hoverOpen;

  useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !contentRef.current?.contains(target)
      ) {
        setPinned(false);
        setHoverOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setPinned(false);
        setHoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pinned]);

  return (
    <TooltipPrimitive.Root
      open={isOpen}
      delayDuration={delayMs}
      onOpenChange={(next) => {
        setHoverOpen(next);
        if (!next && !pinned) {
          setHoverOpen(false);
        }
      }}
    >
      <TooltipPrimitive.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={`Ayuda: ${topic}`}
          aria-expanded={pinned}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setPinned((prev) => !prev);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setPinned(false);
              setHoverOpen(false);
            }
          }}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:text-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)] cursor-help"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          ref={contentRef}
          role="tooltip"
          side="top"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-w-[260px] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-primary)] shadow-lg select-text"
        >
          {text}
          <TooltipPrimitive.Arrow className="fill-[var(--border-subtle)]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
