import { Gamepad2, Settings, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "./i18n/context";

export type NavEntry = "games" | "settings";

interface Props {
  current: NavEntry;
  /** While an update runs, leaving the chronicle is locked. */
  isLocked: boolean;
  /** `from` is the pressed entry: focus comes back to it after a screen closes. */
  onGo: (entry: NavEntry, from: HTMLElement) => void;
}

const ENTRIES: { entry: NavEntry; icon: LucideIcon }[] = [
  { entry: "games", icon: Gamepad2 },
  { entry: "settings", icon: Settings },
];

/**
 * The app's main menu, a bar fixed at the bottom of the window. First in the page so it
 * is the first landmark keyboard and screen reader users meet. "Jeux" covers
 * the hub, a game's parties and a chronicle; it leads back to the hub.
 */
export function BottomNav({ current, isLocked, onGo }: Props) {
  const { t } = useI18n();
  const labels: Record<NavEntry, string> = { games: t.app.games, settings: t.app.settings };
  const nav = useRef<HTMLElement>(null);

  // Its height, which follows the text size and the zoom, for what must stay in view above it.
  useEffect(() => {
    const element = nav.current;
    if (!element) return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() => root.setProperty("--bottom-nav-height", `${element.offsetHeight}px`));
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty("--bottom-nav-height");
    };
  }, []);

  return (
    <nav ref={nav} className="bottom-nav" aria-label={t.app.navigation}>
      <ul>
        {ENTRIES.map(({ entry, icon: Icon }) => (
          <li key={entry}>
            <button
              id={`nav-${entry}`}
              aria-current={current === entry ? "page" : undefined}
              disabled={isLocked}
              onClick={(e) => onGo(entry, e.currentTarget)}
            >
              <Icon aria-hidden="true" focusable="false" size="1.5em" />
              <span>{labels[entry]}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
