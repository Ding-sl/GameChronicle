import type { ReactNode } from "react";

interface Props {
  level: 2 | 3 | 4;
  /** Heading id, used by `aria-labelledby` on the section and to move focus here. */
  id: string;
  /** -1 when other controls move focus to this heading. */
  tabIndex?: number;
  isOpen: boolean;
  onToggle: () => void;
  /** Id of the content this heading shows and hides. */
  panelId: string;
  children: ReactNode;
}

/**
 * A section heading that collapses its content (WAI-ARIA disclosure pattern): the heading
 * stays in the outline, the button inside it carries the title and `aria-expanded`.
 */
export function CollapsibleHeading({ level, id, tabIndex, isOpen, onToggle, panelId, children }: Props) {
  const Heading = level === 2 ? "h2" : level === 3 ? "h3" : "h4";
  return (
    <Heading id={id} tabIndex={tabIndex} className="collapsible">
      <button type="button" className="disclosure" aria-expanded={isOpen} aria-controls={panelId} onClick={onToggle}>
        <span className="disclosure-icon" aria-hidden="true" />
        <span className="disclosure-label">{children}</span>
      </button>
    </Heading>
  );
}
