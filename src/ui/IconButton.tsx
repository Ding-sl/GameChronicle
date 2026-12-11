import type { LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";

/** Pause before the label shows under a pointer resting on the button. */
const HOVER_DELAY_MS = 300;
/** Space kept between the label and the window's edges. */
const EDGE_MARGIN_PX = 8;

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label" | "title"> {
  icon: LucideIcon;
  /** Short label shown on hover and keyboard focus ("Supprimer"). */
  label: string;
  /**
   * Full accessible name when the label alone is ambiguous ("Supprimer Skyrim"). It must
   * start with `label`, so voice control users can say what they see (WCAG 2.5.3).
   */
  name?: string;
  /** Visible text next to the icon, such as a count. */
  children?: ReactNode;
  /** Red on hover: the action deletes something. */
  isDanger?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * A secondary action shown as an icon. Its label appears in a tooltip on hover and on
 * keyboard focus; the tooltip can be hovered itself and Escape hides it (WCAG 1.4.13).
 */
export function IconButton({ icon: Icon, label, name, children, isDanger = false, className, ref, ...button }: Props) {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [placement, setPlacement] = useState<{ shift: number; isAbove: boolean }>({ shift: 0, isAbove: false });
  const tooltip = useRef<HTMLSpanElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isShown = (isHovered || isFocused) && !isDismissed;

  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  useEffect(() => {
    if (!isShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDismissed(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isShown]);

  // Kept inside the window: shifted sideways near an edge, above the button near the bottom.
  useLayoutEffect(() => {
    if (!isShown || !tooltip.current) return;
    const box = tooltip.current.getBoundingClientRect();
    const base = box.left - placement.shift;
    const overflowRight = base + box.width - (window.innerWidth - EDGE_MARGIN_PX);
    const shift = overflowRight > 0 ? -overflowRight : Math.max(0, EDGE_MARGIN_PX - base);
    const isAbove = placement.isAbove || box.bottom > window.innerHeight - EDGE_MARGIN_PX;
    if (shift !== placement.shift || isAbove !== placement.isAbove) setPlacement({ shift, isAbove });
  }, [isShown, placement]);

  const reset = () => {
    setIsDismissed(false);
    setPlacement({ shift: 0, isAbove: false });
  };

  return (
    <span
      className="icon-button-wrap"
      onPointerEnter={() => {
        hoverTimer.current = setTimeout(() => setIsHovered(true), HOVER_DELAY_MS);
      }}
      onPointerLeave={() => {
        if (hoverTimer.current) clearTimeout(hoverTimer.current);
        setIsHovered(false);
        if (!isFocused) reset();
      }}
    >
      <button
        {...button}
        ref={ref}
        className={["icon-button", isDanger && "is-danger", children !== undefined && "has-text", className]
          .filter(Boolean)
          .join(" ")}
        aria-label={name ?? label}
        onFocus={(e) => {
          // A click focuses the button too; only keyboard focus shows the label at once.
          if (e.currentTarget.matches(":focus-visible")) setIsFocused(true);
          button.onFocus?.(e);
        }}
        onBlur={(e) => {
          setIsFocused(false);
          if (!isHovered) reset();
          button.onBlur?.(e);
        }}
      >
        <Icon aria-hidden="true" focusable="false" size="1.25em" strokeWidth={2} />
        {children}
      </button>
      {/* The button already carries the label in its name: hidden from screen readers. */}
      <span
        ref={tooltip}
        className={`tooltip${placement.isAbove ? " is-above" : ""}`}
        hidden={!isShown}
        aria-hidden="true"
        style={{ translate: `calc(-50% + ${placement.shift}px) 0` }}
      >
        {label}
      </span>
    </span>
  );
}
