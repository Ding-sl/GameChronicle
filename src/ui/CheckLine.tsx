import { CircleCheck, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Check, CheckStatus } from "../core/diagnostics";
import { checkDetails, checkText } from "./diagnosticText";
import { useI18n } from "./i18n/context";

const ICONS: Record<CheckStatus, LucideIcon> = { ok: CircleCheck, warning: TriangleAlert, problem: CircleX };

/** One result of the diagnostics: its status in words (never by the icon or colour alone), then what was found. */
export function CheckLine({ check }: { check: Check }) {
  const { language, t } = useI18n();
  const Icon = ICONS[check.status];
  const details = checkDetails(check.info);
  return (
    <div className={`check is-${check.status}`}>
      <Icon className="check-icon" aria-hidden="true" focusable="false" size="1.25em" />
      <div className="check-body">
        <p>
          <strong>{t.diagnostics.statuses[check.status]}</strong>
          <span aria-hidden="true"> — </span>
          <span className="sr-only">: </span>
          {checkText(t, language, check.info)}
        </p>
        {details.length > 0 && (
          <details>
            <summary>{t.diagnostics.details}</summary>
            <ul lang="en">
              {details.map((detail) => <li key={detail}>{detail}</li>)}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
