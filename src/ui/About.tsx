import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import type { Io, ProjectLink } from "../core/io";
import { Found } from "./Highlighted";
import { useI18n } from "./i18n/context";

const PAGES = ["repository", "releases", "bugReport", "contributing"] as const;
const LICENSES = "componentLicenses";

/**
 * "À propos", in the settings: version, licence and the project's pages. `id` makes it a
 * target of the settings' quick access; `isHidden`, left out by their search.
 */
export function About({ io, id, isHidden }: { io: Io; id?: string; isHidden?: boolean }) {
  const { t } = useI18n();
  const [hasLicenses, setHasLicenses] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    io.hasComponentLicenses?.().then(setHasLicenses, (e: unknown) => console.warn("Licences file not checked", e));
  }, [io]);

  const open = (link: ProjectLink) => {
    setHasFailed(false);
    io.openLink?.(link).catch((e: unknown) => {
      console.warn("Link not opened", e);
      setHasFailed(true);
    });
  };

  const links = hasLicenses ? [...PAGES, LICENSES] as const : PAGES;
  return (
    <section className="card" id={id} tabIndex={id ? -1 : undefined} aria-labelledby="about-title" hidden={isHidden}>
      <h2 id="about-title"><Found text={t.about.title} /></h2>
      <p><Found text={t.about.version(io.appVersion ?? "?")} /></p>
      <p className="muted"><Found text={t.about.license} /></p>
      {io.openLink && (
        <>
          <p className="muted" id="about-links-help"><Found text={t.about.linksHelp} /></p>
          <ul className="about-links" aria-describedby="about-links-help">
            {links.map((link) => (
              <li key={link}>
                <button className="link" onClick={() => open(link)}>
                  <Found text={t.about.links[link]} />
                  {link !== LICENSES && <ExternalLink aria-hidden="true" focusable="false" size="1em" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {hasFailed && <p className="error" role="alert">{t.about.openFailed}</p>}
    </section>
  );
}
