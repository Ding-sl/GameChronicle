import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmActions } from "../src/ui/ConfirmActions";
import { I18nProvider } from "../src/ui/i18n/context";

type Element = ReactElement<{ children?: ReactNode; onClick?: () => void }>;

/** The buttons of what a component returns, in order. */
const buttonsIn = (node: ReactNode): Element[] => {
  if (Array.isArray(node)) return node.flatMap(buttonsIn);
  if (typeof node !== "object" || node === null || !("props" in node)) return [];
  const element = node as Element;
  return element.type === "button" ? [element] : buttonsIn(element.props.children);
};

const render = (busyReason: string | null) => {
  const clicks: string[] = [];
  let buttons: Element[] = [];
  const Actions = () => {
    const actions = ConfirmActions({
      label: "Import",
      busyReason,
      onConfirm: () => clicks.push("confirm"),
      onCancel: () => clicks.push("cancel"),
    });
    buttons = buttonsIn(actions);
    return actions;
  };
  const html = renderToStaticMarkup(createElement(I18nProvider, { language: "en", children: createElement(Actions) }));
  for (const { props } of buttons) props.onClick?.();
  const [, id, reason] = /<p id="([^"]*)" role="status"[^>]*>([^<]*)</.exec(html)!;
  const [confirm, cancel] = [...html.matchAll(/<button([^>]*)>/g)].map(([, attributes]) => attributes);
  return { html, confirm, cancel, isDescribed: confirm.includes(`aria-describedby="${id}"`), reason, clicks };
};

describe("choices of a dialog about the app's data", () => {
  it("can both be used when nothing runs", () => {
    const { confirm, isDescribed, reason, clicks } = render(null);
    expect(confirm).toContain('aria-disabled="false"');
    expect([isDescribed, reason]).toEqual([false, ""]);
    expect(clicks).toEqual(["confirm", "cancel"]);
  });

  it("keeps the focus on the one that waits, and says why", () => {
    const { html, confirm, cancel, isDescribed, reason, clicks } = render("An update is running.");
    expect(confirm).toContain('aria-disabled="true"');
    expect([isDescribed, reason]).toEqual([true, "An update is running."]);
    expect(cancel).not.toContain("disabled");
    expect(clicks).toEqual(["cancel"]);
    // `disabled` would drop the focus.
    expect(html).not.toMatch(/\sdisabled/);
  });
});
