import { History } from "lucide-react";
import { useRef, useState } from "react";
import { isPlayerText, type EpisodeVersion } from "../core/history";
import { LEGACY_WRITING_LANGUAGE } from "../core/language";
import { formatDateTime } from "./i18n";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { Modal } from "./Modal";

interface Props {
  episodeNumber: number;
  /** Earlier texts, newest first. */
  versions: EpisodeVersion[];
  isLocked: boolean;
  onRestore: (index: number) => void;
}

/** "Versions précédentes": an icon with their number, opening the earlier texts of an episode in a dialog. */
export function EpisodeVersions({ episodeNumber, versions, isLocked, onRestore }: Props) {
  const { language, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = `versions-${episodeNumber}-title`;
  const helpId = `versions-${episodeNumber}-help`;

  return (
    <>
      <IconButton
        icon={History}
        label={t.versions.label}
        name={t.versions.openAria(episodeNumber, versions.length)}
        aria-haspopup="dialog"
        onClick={() => setIsOpen(true)}
      >
        <span className="icon-count">{versions.length}</span>
      </IconButton>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        titleId={titleId}
        descriptionId={helpId}
        initialFocus={heading}
        className="versions-dialog"
      >
        <h2 id={titleId} ref={heading} tabIndex={-1}>{t.versions.title(episodeNumber)}</h2>
        <p className="muted" id={helpId}>{t.versions.help}</p>
        <ol className="versions">
          {versions.map((version, index) => {
            const date = formatDateTime(Date.parse(version.generatedAt), language);
            const lang = version.language ?? LEGACY_WRITING_LANGUAGE;
            return (
              <li key={version.generatedAt}>
                <h3 lang={lang}>{version.title}</h3>
                <p className="muted">{isPlayerText(version) ? t.versions.correctedAt(date) : t.versions.writtenAt(date, version.model)}</p>
                <p lang={lang}>{version.summary}</p>
                <button
                  className="ghost"
                  // aria-disabled rather than disabled: an update may start by itself while the button has the focus.
                  aria-disabled={isLocked}
                  aria-label={t.versions.restoreAria(date)}
                  onClick={() => {
                    if (isLocked) return;
                    setIsOpen(false);
                    onRestore(index);
                  }}
                >
                  {t.versions.restore}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="actions">
          <button onClick={() => setIsOpen(false)}>{t.common.close}</button>
        </div>
      </Modal>
    </>
  );
}
