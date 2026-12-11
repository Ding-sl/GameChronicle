import { useEffect, useRef } from "react";
import type { ServiceId } from "../core/services";
import { useI18n } from "./i18n/context";

interface Props {
  /** Goes to the settings of this service, where its choice is saved. */
  onChoose: (service: ServiceId) => void;
  onLater: () => void;
}

/** First launch without Claude Code: who writes the recaps? */
export function SetupScreen({ onChoose, onLater }: Props) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);

  // Announce the screen and start keyboard navigation from its top.
  useEffect(() => heading.current?.focus(), []);

  const choices: { service: ServiceId; title: string; text: string; button: string }[] = [
    { service: "claude", title: t.setup.claudeTitle, text: t.setup.claudeText, button: t.setup.claude },
    { service: "lmstudio", title: t.setup.localTitle, text: t.setup.localText, button: t.setup.local },
    { service: "openai", title: t.setup.onlineTitle, text: t.setup.onlineText, button: t.setup.online },
  ];

  return (
    <section className="settings">
      <h1 ref={heading} tabIndex={-1}>{t.setup.title}</h1>
      <p className="muted">{t.setup.intro}</p>
      {choices.map(({ service, title, text, button }) => (
        <section key={service} className="card" aria-labelledby={`setup-${service}`}>
          <h2 id={`setup-${service}`}>{title}</h2>
          <p>{text}</p>
          <button onClick={() => onChoose(service)}>{button}</button>
        </section>
      ))}
      <div className="actions">
        <button className="ghost" onClick={onLater}>{t.setup.later}</button>
      </div>
    </section>
  );
}
