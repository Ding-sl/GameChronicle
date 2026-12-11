import type { Entry } from "./hubEntries";
import { IconButton } from "./IconButton";

/** A game's actions as icon buttons (tile, table row, game page). */
export function EntryActions({ entry }: { entry: Entry }) {
  return (
    <>
      {entry.actions.map((action) => (
        <IconButton
          key={action.label}
          icon={action.icon}
          label={action.label}
          name={action.name}
          isDanger={action.isDanger}
          aria-haspopup={action.hasDialog ? "dialog" : undefined}
          onClick={(e) => action.onClick(e.currentTarget)}
        />
      ))}
    </>
  );
}
