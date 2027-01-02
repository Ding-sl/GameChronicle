import { Gamepad2, Settings, type LucideIcon } from "lucide-react";
import { useI18n } from "./i18n/context";
import { useHeightVariable } from "./useHeightVariable";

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
  // Its height, which follows the text size and the zoom, for what must stay in view above it.
  const nav = useHeightVariable<HTMLElement>("--bottom-nav-height");

  return (
    <nav ref={nav} className="bottom-nav" aria-label={t.app.navigation}>
      <ul>
        {ENTRIES.map(({ entry, icon: Icon }) => (
          <li key={entry}>
            <button
              id={`nav-${entry}`}
              aria-current={current === entry ? "page" : undefined}
              // aria-disabled rather than disabled: an update may start by itself while the button has the focus.
              aria-disabled={isLocked}
              onClick={isLocked ? undefined : (e) => onGo(entry, e.currentTarget)}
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
