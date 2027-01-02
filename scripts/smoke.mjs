/**
 * Smoke tests against the real app, driven over the Chrome DevTools Protocol of its
 * WebView2. Nothing touches the OS keyboard or mouse: clicks are DOM clicks inside the
 * app's own page, so the user's desktop is never disturbed beyond the window opening.
 *
 *   node scripts/smoke.mjs <scenario> [--keep-open]
 *
 * Scenarios:
 *   inspect   reload, print console errors and the page text
 *   a11y      list accessibility problems detectable from the DOM (hub, then Skyrim's
 *             default character)
 *   hub       audit the game hub, check the "Ouvrir dans l'explorateur" icons and that
 *             open_folder refuses a file, disable then enable CONTROL Resonant, hide then show
 *             an unsupported game, open and cancel its support request and the delete dialog
 *             (config.json is rewritten, the hub ends as it was)
 *   trash     create a throwaway folder in the app data, send it to the recycle bin, and
 *             check that deleting or writing outside the allowed places is refused
 *   control   open CONTROL Resonant's first save slot from the hub, press "Mettre à jour"
 *             and let it run (real Claude calls for the episodes to write), audit, print it
 *   settings  open the app settings, save without changes, check the way back; then
 *             the same with the game settings from the chronicle
 *   gamesettings  open Skyrim's settings from its hub tile: actions bar in view at the top and
 *             the end of the page, scroll padding alone and with another bar kept hidden, audit,
 *             the same in a narrow window, screenshot without the folders in the temp folder; a change left with
 *             "Annuler" is not kept, the focus goes back to the icon (nothing is saved); the save
 *             copies: their size, then "Nettoyer les copies" up to its dialog, audited and
 *             cancelled (nothing goes to the recycle bin)
 *   quickaccess  open the app settings, follow each link of "Accès rapide" (focus, position,
 *             actions bar in view), audit, scroll padding with a long error, screenshot in the temp folder; again in a
 *             narrow window, where it goes above the sections; leaves without saving
 *   settingssearch  open the app settings, Ctrl+F, search a choice's name, a section's
 *             title and a word found nowhere: what stays, the marks, the quick access, the
 *             announcement; audit and screenshot in the temp folder; Escape; leaves without
 *             saving
 *   about     read the "À propos" card of the settings, audit, screenshot in the temp folder
 *             (its links are not followed: they would open the browser)
 *   diagnostics  open the diagnostics from the app settings, run them (one short real Claude
 *             call), print every line, audit, check the way back
 *   services  choose another writing service in the settings, against a fake server on this
 *             PC: key, models, connection test, confirmation for an outside address, audit;
 *             leaves without saving (the test key goes in and out of Windows' credentials)
 *   stop      start "Tout régénérer", audit the work screen, screenshot of it in the temp folder,
 *             press Stop, check the chronicle comes back
 *             (writes nothing in the end, but launches one Claude call)
 *   todos     add a test task, audit it, edit, tick off and delete it (the list ends
 *             as it was; todos.json is rewritten)
 *   threads   remove the first open thread of "Statut", audit, put it back (the card ends as
 *             it was; dismissed.json is rewritten)
 *   language  switch the interface to English, audit, switch back (config.json is
 *             rewritten with both languages set explicitly)
 *   tray      tick "La croix cache l'application…" in the settings, close the window (a
 *             WM_CLOSE message, as Windows sends for the close button: no input simulated),
 *             check the app runs on hidden, launch it again and check the window comes
 *             back and the second launch ends, untick and save, then "Quitter" as the
 *             icon's menu asks it (config.json is rewritten with the option unset)
 *   notifications  read the "Notifications Windows" settings, audit, send a test notification
 *             (it shows on the desktop) and print what the settings say of it, check that a
 *             malformed tag is refused, then minimize and restore the window (window
 *             messages, no input simulated) and print whether the page knows it is out of
 *             view; leaves the settings without saving
 *   appearance  light theme, frost palette and the largest text size, then dark theme,
 *             blood palette and the smallest text size: audit, layout and a screenshot in
 *             the temp folder for each, then the previous choices back (config.json is
 *             rewritten with all three set explicitly)
 *
 * Needs a release build (npx tauri build --no-bundle). Uses the real app data.
 */
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const EXE = fileURLToPath(new URL("../src-tauri/target/release/GameChronicle.exe", import.meta.url));
const PORT = 9333;
const [scenario = "inspect"] = process.argv.slice(2);
const keepOpen = process.argv.includes("--keep-open");

async function launch() {
  const child = spawn(EXE, [], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: "ignore",
  });
  for (let i = 0; i < 40; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find((t) => t.type === "page");
      if (page) return { child, page };
    } catch {
      // not listening yet
    }
    await wait(250);
  }
  child.kill();
  throw new Error("The app did not expose its DevTools port.");
}

/** A button that does nothing for now: the app says it with `aria-disabled`, which keeps the focus. */
const WAITING = ':disabled, [aria-disabled="true"]';

function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) return pending.get(msg.id)?.(msg.result);
    if (msg.method === "Runtime.exceptionThrown") {
      logs.push(`[exception] ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type)) {
      logs.push(`[console.${msg.params.type}] ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
      logs.push(`[log.error] ${msg.params.entry.text}`);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const msgId = ++id;
      pending.set(msgId, resolve);
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  const evaluate = async (expression) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
  const waitFor = async (expression, timeoutMs = 30_000) => {
    for (let t = 0; t < timeoutMs; t += 250) {
      if (await evaluate(expression)) return true;
      await wait(250);
    }
    return false;
  };
  const click = (label) =>
    evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === ${JSON.stringify(label)} || b.getAttribute('aria-label') === ${JSON.stringify(label)});
      if (!b) return 'missing';
      if (b.matches('${WAITING}')) return 'disabled';
      b.click();
      return 'ok';
    })()`);
  const opened = new Promise((resolve) => (ws.onopen = resolve));
  return { ws, logs, send, evaluate, waitFor, click, opened };
}

/**
 * Asks Windows about the app's main window, or sends it WM_CLOSE (what the close button
 * does); no keyboard or mouse input. Returns "visible", "hidden", "closed" or "none".
 */
function appWindow(pid, action) {
  const script = `
    Add-Type -Namespace Smoke -Name W -MemberDefinition '
      [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
      [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
      public delegate bool EnumProc(IntPtr h, IntPtr p);
      [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr p);
      [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
      [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
    '
    $found = [IntPtr]::Zero
    [Smoke.W]::EnumWindows({ param($h, $p)
      $owner = 0; [void][Smoke.W]::GetWindowThreadProcessId($h, [ref]$owner)
      $title = New-Object System.Text.StringBuilder 256; [void][Smoke.W]::GetWindowText($h, $title, 256)
      if ($owner -eq ${pid} -and $title.ToString() -eq 'Game Chronicle') { $script:found = $h; return $false }
      return $true }, [IntPtr]::Zero) | Out-Null
    if ($found -eq [IntPtr]::Zero) { 'none' }
    elseif ('${action}' -eq 'close') { [void][Smoke.W]::PostMessage($found, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); 'closed' }
    elseif ('${action}' -eq 'minimize') { [void][Smoke.W]::PostMessage($found, 0x112, [IntPtr]0xF020, [IntPtr]::Zero); 'minimized' }
    elseif ('${action}' -eq 'restore') { [void][Smoke.W]::PostMessage($found, 0x112, [IntPtr]0xF120, [IntPtr]::Zero); 'restored' }
    elseif ([Smoke.W]::IsWindowVisible($found)) { 'visible' } else { 'hidden' }`;
  const out = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  return (out.stdout || out.stderr).trim();
}

const BUTTON_STATE = `JSON.stringify([...document.querySelectorAll('button')]
  .map((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) + (b.matches('${WAITING}') ? ' [disabled]' : '')))`;

const A11Y_AUDIT = `JSON.stringify((() => {
  const problems = [];
  // Hidden subtrees are out of the accessibility tree: audit only what is shown.
  const all = (sel) => [...document.querySelectorAll(sel)].filter((el) => !el.closest('[hidden]'));
  const name =(el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent || el.textContent || '').trim();
  for (const b of all('button')) if (!name(b)) problems.push('button without accessible name: ' + b.outerHTML.slice(0, 80));
  for (const i of all('input, textarea, select')) {
    const labelled = i.labels?.length || i.getAttribute('aria-label') || i.getAttribute('aria-labelledby');
    if (!labelled) problems.push('field without label: ' + i.outerHTML.slice(0, 80));
  }
  for (const img of all('img')) if (!img.hasAttribute('alt')) problems.push('img without alt');
  for (const svg of all('svg')) if (!svg.closest('[aria-hidden="true"]') && !svg.getAttribute('role')) problems.push('svg exposed without role/name');
  const levels = all('h1,h2,h3,h4').map((h) => Number(h.tagName[1]));
  if (levels.filter((l) => l === 1).length !== 1) problems.push('expected exactly one h1, got ' + levels.filter((l) => l === 1).length);
  levels.forEach((l, i) => { if (i > 0 && l > levels[i - 1] + 1) problems.push('heading level jumps from h' + levels[i - 1] + ' to h' + l); });
  if (!document.documentElement.lang) problems.push('html without lang');
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) problems.push('duplicate ids: ' + [...new Set(dup)].join(', '));
  return problems;
})())`;

const HUB_READY = `!!document.querySelector('.hub') && !document.querySelector('.hub [role=status]:not(.sr-only)')`;

/** A game's page with its parties loaded (or none found). */
const PARTIES_OR_CHRONICLE = `!!document.querySelector('.character, .chronicle-header') || document.body.innerText.includes('Aucune sauvegarde')`;

/** The chronicle on screen with nothing under way: its "Mettre à jour" button is back and the menu unlocked. */
const CHRONICLE_IDLE = `[...document.querySelectorAll('.chronicle-header .actions button')].some((b) => b.textContent === 'Mettre à jour' && !b.matches('${WAITING}')) && !document.getElementById('nav-settings')?.matches('${WAITING}')`;

/**
 * Until the chronicle on screen is idle, its update on opening (or copy of the saves) done.
 * Checked twice: that update may start just after the chronicle shows.
 */
async function waitChronicleIdle(app, timeoutMs = 120_000) {
  if (!(await app.waitFor(CHRONICLE_IDLE, timeoutMs))) return false;
  await wait(1_500);
  return app.waitFor(CHRONICLE_IDLE, timeoutMs);
}

/** The app opens on the hub: Skyrim, then its default partie, until the update ends. */
async function openDefaultChronicle(app) {
  await app.waitFor(`!!document.querySelector('.hub')`);
  await app.evaluate(`document.getElementById('game-skyrim-se')?.click()`);
  await app.waitFor(PARTIES_OR_CHRONICLE, 60_000);
  await app.evaluate(`(document.querySelector('.character.is-default') ?? document.querySelector('.character'))?.click()`);
  return waitChronicleIdle(app);
}

/** From the chronicle: the game settings icon of its header. */
async function openGameSettings(app) {
  const result = await app.evaluate(`(() => {
    const b = document.querySelector('.chronicle-header button[aria-label^="Paramètres du jeu"]');
    if (!b) return 'missing';
    b.focus();
    b.click();
    return 'ok';
  })()`);
  await wait(500);
  return result;
}

/** The main menu's entries, from their ids (labels change with the language). */
const NAV_SETTINGS = "document.getElementById('nav-settings')";
const NAV_GAMES = "document.getElementById('nav-games')";

/** A writing server on this PC that only knows the connection test; `keys` are those it was sent. */
async function startFakeServer() {
  const keys = new Set();
  const server = createServer((req, res) => {
    keys.add(req.headers.authorization);
    req.resume().on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(req.url.endsWith("/models")
        ? { data: [{ id: "test-model", context_length: 8192 }] }
        : { choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  return { url: `http://127.0.0.1:${server.address().port}/v1`, keys, stop };
}

const scenarios = {
  async inspect(app) {
    await app.send("Page.reload", { ignoreCache: true });
    await app.waitFor(`!document.body.innerText.includes('Lecture des sauvegardes')`, 15_000);
    await wait(3_000);
    console.log(await app.evaluate("document.body.innerText"));
  },

  async a11y(app) {
    await app.waitFor(HUB_READY, 60_000);
    const hub = { audit: JSON.parse(await app.evaluate(A11Y_AUDIT)) };
    hub.tabs = await app.evaluate(`[...document.querySelectorAll('.hub [role=tab]')].map((b) => b.textContent + (b.getAttribute('aria-selected') === 'true' ? ' *' : '')).join(' | ')`);
    // Arrow keys move between the screens of the games menu.
    hub.arrowKey = await app.evaluate(`(() => {
      const tab = document.querySelector('.hub [role=tab][aria-selected=true]');
      tab.focus();
      tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return new Promise((resolve) => setTimeout(() => resolve(document.activeElement?.id + ' selected=' + document.activeElement?.getAttribute('aria-selected')), 100));
    })()`);
    await app.evaluate(`document.getElementById('hub-tab-unsupported').click()`);
    await wait(500);
    hub.withUnsupported = JSON.parse(await app.evaluate(A11Y_AUDIT));
    hub.unsupported = await app.evaluate(`[...document.querySelectorAll('#hub-panel .tile-title')].map((s) => s.textContent).join(' | ')`);
    hub.unsupportedArt = await app.evaluate(`[...document.querySelectorAll('#hub-panel .game-art')].map((a) => a.className.replace('game-art ', '') + (a.querySelector('img') ? ' +img' : '')).join(' | ')`);
    await app.evaluate(`document.getElementById('hub-tab-enabled').click()`);
    await wait(200);
    hub.nav = await app.evaluate(`JSON.stringify({
      firstLandmark: document.querySelector('nav, main')?.tagName,
      current: document.querySelector('.bottom-nav [aria-current=page]')?.textContent,
    })`);
    // Game images: a store image, an icon or the initials on each tile.
    hub.art = await app.evaluate(`[...document.querySelectorAll('.game-art')].map((a) => a.className + (a.querySelector('img') ? ' +img' : '')).join(' | ')`);
    // Icon tooltips: shown on keyboard focus, hidden by Escape, accessible name on the button.
    hub.tooltip = await app.evaluate(`(() => {
      const b = document.querySelector('.tile-actions .icon-button');
      if (!b) return 'no icon button';
      // As a keyboard user's focus: programmatic focus is not always :focus-visible.
      b.focus({ focusVisible: true });
      return new Promise((resolve) => setTimeout(() => {
        const tip = b.parentElement.querySelector('.tooltip');
        const shown = !tip.hidden;
        const text = tip.textContent;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        // The actions show over the blurred image while one of them has the focus.
        const overlay = getComputedStyle(b.closest('.tile-actions')).opacity;
        setTimeout(() => {
          resolve(JSON.stringify({ name: b.getAttribute('aria-label'), text, shown, hiddenByEscape: tip.hidden, overlay }));
          b.blur();
        }, 100);
      }, 100));
    })()`);
    console.log("chronicle opened:", await openDefaultChronicle(app));
    const report = {
      hub,
      chronicle: JSON.parse(await app.evaluate(A11Y_AUDIT)),
      liveRegion: await app.evaluate(`!!document.querySelector('[role=status]')`),
      hero: await app.evaluate(`!!document.querySelector('.chronicle-hero')`),
      // Ctrl+F goes to the chronicle's search.
      ctrlF: await app.evaluate(`(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
        const ok = document.activeElement?.id === 'chronicle-search';
        document.activeElement?.blur();
        return ok;
      })()`),
      // Expected: contents open, quests closed, the to-do list open, the journey closed, the
      // latest episode open, every other episode closed.
      expanded: await app.evaluate(
        `[...document.querySelectorAll('.disclosure')].map((b) => b.getAttribute('aria-expanded') === 'true' ? 1 : 0).join('')`,
      ),
    };
    // Toggling a closed episode opens its content and keeps focus on the button.
    report.toggle = await app.evaluate(`(() => {
      const b = [...document.querySelectorAll('.episode .disclosure')].find((b) => b.getAttribute('aria-expanded') === 'false');
      if (!b) return 'no closed episode';
      const panel = document.getElementById(b.getAttribute('aria-controls'));
      b.focus();
      b.click();
      return new Promise((resolve) => setTimeout(() => {
        const opened = b.getAttribute('aria-expanded') === 'true' && !panel.hidden;
        b.click();
        setTimeout(() => resolve({ opened, closedAgain: panel.hidden, focusKept: document.activeElement === b }), 100);
      }, 100));
    })()`);
    // Journey: opened, audited, then the link of its first row to that episode.
    report.journey = await app.evaluate(`(() => {
      const b = document.querySelector('#journey-heading .disclosure');
      if (!b) return 'no journey';
      const panel = document.getElementById('journey-content');
      const wasClosed = panel.hidden;
      b.click();
      return new Promise((resolve) => setTimeout(() => {
        const table = panel.querySelector('table');
        resolve({
          wasClosed,
          opened: !panel.hidden,
          named: !!table.caption?.textContent,
          columns: [...table.tHead.rows[0].cells].map((c) => c.scope).join(' '),
          rowHeaders: [...table.tBodies[0].rows].every((r) => r.cells[0].tagName === 'TH' && r.cells[0].scope === 'row'),
          isOverflowing: panel.scrollWidth > panel.clientWidth,
        });
      }, 100));
    })()`);
    if (report.journey !== "no journey") {
      report.journeyAudit = JSON.parse(await app.evaluate(A11Y_AUDIT));
      report.journeyLink = await app.evaluate(`(() => {
        const opened = (n) => document.querySelector('#episode-' + n + ' .disclosure')?.getAttribute('aria-expanded') === 'true';
        document.querySelector('#journey-content tbody .link').click();
        return new Promise((resolve) => setTimeout(() => {
          const result = { focus: document.activeElement?.id, opened: opened(1) };
          document.querySelector('#journey-heading .disclosure').click();
          resolve(result);
        }, 100));
      })()`);
    }
    // Search: type a word of the latest episode title, check the filter, then Escape.
    report.search = await app.evaluate(`(() => {
      const input = document.getElementById('chronicle-search');
      const title = document.querySelector('.episode .disclosure-label span[lang]')?.textContent ?? '';
      const word = title.split(/[^\\p{L}]+/u).sort((a, b) => b.length - a.length)[0];
      if (!input || !word) return 'no titled episode';
      const type = (value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      input.focus();
      type(word);
      return new Promise((resolve) => setTimeout(() => {
        const visible = [...document.querySelectorAll('.episode')].filter((e) => !e.closest('[hidden]'));
        const result = {
          word,
          episodesShown: visible.length,
          allOpen: visible.every((e) => e.querySelector('.disclosure').getAttribute('aria-expanded') === 'true'),
          marks: document.querySelectorAll('mark').length,
          leadHidden: !!document.querySelector('.chronicle-lead')?.hidden,
          announced: document.querySelector('.search [role=status]')?.textContent,
        };
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        setTimeout(() => {
          result.cleared = input.value === '' && !document.querySelector('.chronicle-lead').hidden && !document.querySelector('mark');
          result.focusKept = document.activeElement === input;
          resolve(JSON.stringify(result));
        }, 200);
      }, 1000));
    })()`);
    try { report.search = JSON.parse(report.search); } catch {}
    // Contents (open by default): follow the last entry (the oldest episode), focus lands on it.
    report.toc = await app.evaluate(`(() => {
      const toggle = document.querySelector('#toc-title .disclosure');
      if (!toggle) return 'no contents';
      const wasOpen = toggle.getAttribute('aria-expanded') === 'true';
      if (!wasOpen) toggle.click();
      return new Promise((resolve) => setTimeout(() => {
        const links = [...document.querySelectorAll('#toc-content button')];
        const last = links[links.length - 1];
        if (!last) return resolve('empty');
        last.click();
        setTimeout(() => {
          const el = document.activeElement;
          const panel = el && document.getElementById(el.id + '-content');
          resolve(JSON.stringify({
            entries: links.length,
            focus: el?.id,
            opened: !!panel && !panel.hidden,
            inView: !!el && el.getBoundingClientRect().top < innerHeight,
            openByDefault: wasOpen,
          }));
        }, 300);
      }, 100));
    })()`);
    try { report.toc = JSON.parse(report.toc); } catch {}
    // A quest of the side panel (opened first: collapsed by default) opens a modal dialog;
    // closing it gives focus back.
    const questOpened = await app.evaluate(`(() => {
      const toggle = document.querySelector('#quests-title .disclosure');
      if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
      const b = document.querySelector('.quest-list button');
      if (!b) return false;
      b.focus();
      b.click();
      return true;
    })()`);
    if (questOpened) {
      await wait(200);
      report.questDialog = await app.evaluate(`(() => {
        const d = document.querySelector('.quest-dialog');
        return {
          modal: d.matches(':modal'),
          named: !!document.getElementById(d.getAttribute('aria-labelledby'))?.textContent,
          focusInside: d.contains(document.activeElement),
        };
      })()`);
      report.questDialog.audit = JSON.parse(await app.evaluate(A11Y_AUDIT));
      await app.click("Fermer");
      await wait(200);
      report.questDialog.closed = await app.evaluate(`!document.querySelector('.quest-dialog').open`);
      report.questDialog.focusBack = await app.evaluate(`document.activeElement === document.querySelector('.quest-list button')`);
      // Its episode link closes it and leaves focus (and the scroll) on that episode.
      report.questDialog.episodeLink = await app.evaluate(`(() => {
        document.querySelector('.quest-list button').click();
        return new Promise((resolve) => setTimeout(() => {
          document.querySelector('.quest-dialog .quest-facts button').click();
          setTimeout(() => {
            const el = document.activeElement;
            resolve(/^episode-\\d+$/.test(el?.id ?? '') && el.getBoundingClientRect().top < innerHeight);
          }, 300);
        }, 200));
      })()`);
    }
    // "Tout régénérer" asks for confirmation in an alert dialog focused on Annuler.
    // Focused first, as a real click or a key press would: focus must come back to it.
    const regenerateOpened = await app.evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Tout régénérer');
      if (!b || b.matches('${WAITING}')) return false;
      b.focus();
      b.click();
      return true;
    })()`);
    if (regenerateOpened) {
      await wait(200);
      report.regenerateDialog = JSON.parse(await app.evaluate(`JSON.stringify((() => {
        const d = document.querySelector('dialog[open]');
        return {
          modal: !!d?.matches(':modal'),
          role: d?.getAttribute('role'),
          named: !!document.getElementById(d?.getAttribute('aria-labelledby'))?.textContent,
          described: !!document.getElementById(d?.getAttribute('aria-describedby'))?.textContent,
          focus: document.activeElement?.textContent,
        };
      })())`));
      report.regenerateDialog.audit = JSON.parse(await app.evaluate(A11Y_AUDIT));
      await app.click("Annuler");
      await wait(200);
      report.regenerateDialog.closed = await app.evaluate(`!document.querySelector('dialog[open]')`);
      report.regenerateDialog.focusBack = await app.evaluate(`document.activeElement?.textContent`);
    }
    // The form that corrects an episode: opened, audited and cancelled, nothing is saved.
    const editorOpened = await app.evaluate(`(() => {
      const b = [...document.querySelectorAll('.episode button[aria-label^="Modifier l\\'épisode"]')].find((b) => !b.closest('[hidden]'));
      if (!b || b.matches('${WAITING}')) return false;
      b.focus();
      b.click();
      return true;
    })()`);
    if (editorOpened) {
      await wait(200);
      report.episodeEditor = {
        focus: await app.evaluate(`document.activeElement?.labels?.[0]?.textContent`),
        filled: await app.evaluate(`[...document.querySelectorAll('.episode-editor input, .episode-editor textarea')].every((f) => f.value.trim() !== '')`),
        audit: JSON.parse(await app.evaluate(A11Y_AUDIT)),
      };
      await app.evaluate(`document.querySelector('.episode-editor button.ghost').click()`);
      await wait(200);
      report.episodeEditor.closed = await app.evaluate(`!document.querySelector('.episode-editor')`);
      report.episodeEditor.focusBack = await app.evaluate(`document.activeElement?.getAttribute('aria-label')`);
    } else {
      report.episodeEditor = "no written episode open";
    }
    // Earlier versions of an episode, when one has been rewritten: open, audit, close.
    const versionsOpened = await app.evaluate(`(() => {
      const b = [...document.querySelectorAll('.episode button[aria-haspopup=dialog]')].find((b) => !b.closest('[hidden]'));
      if (!b) return false;
      b.focus();
      b.click();
      return true;
    })()`);
    if (versionsOpened) {
      await wait(200);
      report.versionsDialog = {
        modal: await app.evaluate(`!!document.querySelector('.versions-dialog[open]')?.matches(':modal')`),
        focus: await app.evaluate(`document.activeElement?.tagName`),
        audit: JSON.parse(await app.evaluate(A11Y_AUDIT)),
      };
      await app.click("Fermer");
      await wait(200);
      report.versionsDialog.focusBack = await app.evaluate(`document.activeElement?.getAttribute('aria-label')`);
    } else {
      report.versionsDialog = "no earlier version yet";
    }
    if ((await app.click("Paramètres")) === "ok") {
      await wait(500);
      report.settings = JSON.parse(await app.evaluate(A11Y_AUDIT));
      report.focusAfterOpen = await app.evaluate("document.activeElement?.outerHTML.slice(0, 60)");
      await app.click("Annuler");
      await wait(300);
      report.focusAfterClose = await app.evaluate("document.activeElement?.id");
    }
    if ((await openGameSettings(app)) === "ok") {
      report.gameSettings = JSON.parse(await app.evaluate(A11Y_AUDIT));
      report.gameFocusAfterOpen = await app.evaluate("document.activeElement?.outerHTML.slice(0, 60)");
      await app.click("Annuler");
      await wait(300);
      report.gameFocusAfterClose = await app.evaluate("document.activeElement?.getAttribute('aria-label')");
    }
    // "Jeux" leads back to the grid, focus on the game that was open; "Jeux" is the
    // current entry. Then Skyrim's page: focus on its title, the sidebar marks it, a
    // partie is named alone; arrows move in the sidebar, Ctrl+F goes to its filter,
    // "Tous les jeux" comes back to the grid.
    await app.evaluate(`${NAV_GAMES}.click()`);
    await app.waitFor(`!!document.querySelector('#hub-panel')`);
    report.focusBackOnGrid = await app.evaluate(`document.activeElement?.id`);
    report.navCurrentOnHub = await app.evaluate(`document.querySelector('.bottom-nav [aria-current=page]')?.textContent`);
    await app.evaluate(`document.getElementById('game-skyrim-se')?.click()`);
    await app.waitFor(PARTIES_OR_CHRONICLE, 60_000);
    report.gamePage = await app.evaluate(`JSON.stringify((() => {
      const b = document.querySelector('.character');
      return {
        focus: document.activeElement?.outerHTML.slice(0, 50),
        current: document.querySelector('.game-nav [aria-current=page]')?.textContent,
        items: document.querySelectorAll('.game-nav-item').length,
        partie: b && document.getElementById(b.getAttribute('aria-labelledby'))?.textContent,
        details: [...document.querySelectorAll('.game-facts dt')].map((d) => d.textContent).join(', '),
      };
    })())`);
    // "Ce qui est raconté", closed at first: opens in place and keeps the focus.
    report.coverage = await app.evaluate(`(() => {
      const button = document.querySelector('#game-coverage-title button');
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      const closed = panel.hidden && button.getAttribute('aria-expanded') === 'false';
      button.focus();
      button.click();
      return new Promise((resolve) => setTimeout(() => resolve(JSON.stringify({
        closed,
        opened: !panel.hidden && button.getAttribute('aria-expanded') === 'true',
        focusKept: document.activeElement === button,
        lists: [...panel.querySelectorAll('h3')].map((h) => h.textContent),
        fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      })), 100));
    })()`);
    report.gamePageAudit = JSON.parse(await app.evaluate(A11Y_AUDIT));
    report.sidebarKeys = await app.evaluate(`(() => {
      const items = [...document.querySelectorAll('.game-nav-item')];
      items[0].focus();
      items[0].closest('ul').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      const end = document.activeElement === items[items.length - 1];
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() =>
        resolve(JSON.stringify({ end, ctrlF: document.activeElement?.type === 'search' })))));
    })()`);
    await app.click("Tous les jeux");
    await wait(300);
    report.backToGrid = await app.evaluate(`document.activeElement?.id`);
    console.log(JSON.stringify(report, null, 2));
  },

  async control(app) {
    // From the hub, CONTROL Resonant's first slot (the game must be enabled).
    const clickContaining = (selector, text) => app.evaluate(`(() => {
      const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.includes(${JSON.stringify(text)}));
      if (!b) return 'missing';
      b.click();
      return 'ok';
    })()`);
    await app.waitFor(`!!document.querySelector('.hub')`);
    console.log("game:", await app.evaluate(`document.getElementById('game-control-resonant') ? (document.getElementById('game-control-resonant').click(), 'ok') : 'missing'`));
    await app.waitFor(PARTIES_OR_CHRONICLE, 60_000);
    console.log("audit game page:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("characters:", await app.evaluate(`[...document.querySelectorAll('.character')].map((b) => b.innerText.replace(/\\s+/g, ' ')).join(' | ')`));
    console.log("audit characters:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    await app.evaluate(`document.querySelector('.character')?.click()`);
    // Opening may only copy the saves (automatic update off): "Mettre à jour" writes.
    console.log("opened:", await waitChronicleIdle(app, 600_000));
    console.log("update:", await app.click("Mettre à jour"));
    // Done when the status says the chronicle is up to date or how many texts were written.
    console.log("updated:", await app.waitFor(`/Chronique à jour|rédigés? en/.test(document.body.innerText) || !!document.querySelector('.error')`, 600_000));
    console.log("audit chronicle:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("quest panel:", await app.evaluate(`!!document.querySelector('.quest-panel, #quests')`));
    console.log(await app.evaluate(`document.querySelector('main')?.innerText`));
  },

  async hub(app) {
    console.log("ready:", await app.waitFor(HUB_READY, 60_000));
    const state = () =>
      app.evaluate(`JSON.stringify({
        tabs: [...document.querySelectorAll('.hub [role=tab]')].map((b) => b.textContent + (b.getAttribute('aria-selected') === 'true' ? ' *' : '')).join(' | '),
        games: [...document.querySelectorAll('#hub-panel .tile-title')].map((e) => e.textContent).join(' | '),
        announced: document.querySelector('.hub .sr-only[role=status]')?.textContent,
        focus: document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.outerHTML.slice(0, 60),
      })`);
    const tab = (name) => app.evaluate(`document.getElementById('hub-tab-${name}')?.click()`).then(() => wait(300));
    // The scan at launch, then the install folders it leads to.
    await app.waitFor(`document.getElementById('hub-tab-unsupported')?.textContent.includes('(')`, 60_000);
    await wait(1_000);
    console.log("before:", await state());
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    // "Ouvrir dans l'explorateur", first action of each game whose folder exists (not
    // clicked: it would open a window); the command refuses a file.
    const folderIcons = () =>
      app.evaluate(`[...document.querySelectorAll('#hub-panel [data-entry]')].map((e) =>
        e.querySelector('.icon-button')?.getAttribute('aria-label')?.startsWith("Ouvrir dans l'explorateur") ? 'first' : 'none').join(' ')`);
    console.log("folder icons enabled:", await folderIcons());
    console.log(
      "open_folder refuses a file:",
      await app.evaluate(`(async () => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        const dataDir = await invoke('plugin:path|resolve_directory', { directory: 14 });
        try {
          await invoke('open_folder', { path: dataDir + '\\\\config.json' });
          return false;
        } catch (e) {
          return String(e).startsWith('not a folder');
        }
      })()`),
    );
    // Disable then enable CONTROL Resonant: the screen stays, focus moves to the next game.
    console.log("disable:", await app.click("Désactiver CONTROL Resonant"));
    await wait(300);
    console.log("disabled:", await state());
    await tab("available");
    console.log("available:", await state());
    console.log("audit available:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("enable:", await app.click("Activer CONTROL Resonant"));
    await wait(300);
    console.log("enabled again:", await state());
    // Hide the first unsupported name, then show it again from "Retirés".
    await tab("unsupported");
    console.log("folder icons unsupported:", await folderIcons());
    const name = await app.evaluate(`document.querySelector('#hub-panel .tile-title')?.textContent`);
    if (name) {
      // Its support request, cancelled: the other buttons would open the browser.
      await app.evaluate(`(() => {
        const b = document.querySelector('button[aria-label=${JSON.stringify(`Demander la prise en charge de ${name}`)}]');
        b?.focus();
        b?.click();
      })()`);
      await wait(300);
      console.log("request:", await app.evaluate(`JSON.stringify((() => {
        const d = document.querySelector('dialog[open]');
        return { role: d?.getAttribute('role'), focus: document.activeElement?.textContent, text: d?.innerText.replace(/\\s+/g, ' ') };
      })())`));
      console.log("audit request:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
      await app.click("Annuler");
      await wait(300);
      console.log("request closed, focus back:", await app.evaluate("document.activeElement?.getAttribute('aria-label')"));
      console.log(
        "open_link refuses an address:",
        await app.evaluate(`window.__TAURI_INTERNALS__.invoke('open_link', { link: 'https://example.com' }).then(() => false, () => true)`),
      );
      console.log("hide:", name, await app.click(`Masquer ${name}`));
      await wait(300);
      console.log("hidden:", await state());
      await tab("removed");
      console.log("removed screen:", await state());
      console.log("audit removed screen:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
      console.log("show:", await app.click(`Réafficher ${name}`));
      await wait(300);
      console.log("shown again (Retirés gone if it was the only one):", await state());
    }
    await tab("enabled");
    // From a game's page, an action follows the game to its new screen.
    const page = () =>
      app.evaluate(`JSON.stringify({
        sidebar: document.querySelector('.game-nav-tab, .game-nav-toggle')?.textContent,
        title: document.querySelector('.game-detail h1')?.textContent,
        current: document.querySelector('.game-nav [aria-current=page]')?.textContent,
        focus: document.activeElement?.id || document.activeElement?.getAttribute('aria-label'),
      })`);
    await app.evaluate(`document.getElementById('game-control-resonant')?.click()`);
    await wait(500);
    console.log("page:", await page());
    console.log("disable from the page:", await app.click("Désactiver CONTROL Resonant"));
    await wait(500);
    console.log("followed:", await page());
    console.log("enable from the page:", await app.click("Activer CONTROL Resonant"));
    await wait(500);
    console.log("followed back:", await page());
    await app.click("Tous les jeux");
    await wait(300);
    // The delete dialog, opened then cancelled: nothing is deleted.
    // Focused first, as a real click would: focus must come back to it.
    console.log(
      "delete dialog:",
      await app.evaluate(`(() => {
        const b = document.querySelector('button[aria-label="Supprimer CONTROL Resonant"]');
        b.focus();
        b.click();
        return 'ok';
      })()`),
    );
    await app.waitFor(`!document.querySelector('dialog[open] .muted')?.textContent.startsWith('Calcul')`, 60_000);
    console.log(
      "dialog:",
      await app.evaluate(`JSON.stringify((() => {
        const d = document.querySelector('dialog[open]');
        return {
          role: d?.getAttribute('role'),
          focus: document.activeElement?.textContent,
          text: d?.innerText.replace(/\\s+/g, ' '),
        };
      })())`),
    );
    console.log("audit dialog:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("cancel:", await app.click("Annuler"));
    await wait(300);
    console.log("after cancel:", await state());
    console.log("focus back on:", await app.evaluate(`document.activeElement?.getAttribute('aria-label')`));
  },

  async trash(app) {
    await app.waitFor(`!!document.querySelector('.hub')`);
    // The recycle bin command on a throwaway folder of the app data, and a refused path.
    console.log(
      "trash:",
      await app.evaluate(`(async () => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        const dataDir = await invoke('plugin:path|resolve_directory', { directory: 14 });
        const dir = dataDir + '\\\\smoke-trash-test';
        await invoke('write_text', { path: dir + '\\\\note.txt', text: 'smoke' });
        await invoke('move_to_trash', { paths: [dir], gameFolders: {} });
        const gone = !(await invoke('path_exists', { path: dir }));
        const refused = await invoke('move_to_trash', { paths: ['C:\\\\Windows'], gameFolders: {} }).then(() => 'accepted!', (e) => String(e));
        const outside = dataDir + '-smoke-test\\\\note.txt';
        const refusedWrite = await invoke('write_text', { path: outside, text: 'smoke' }).then(() => 'accepted!', (e) => String(e));
        const refusedCopy = await invoke('copy_file', { src: dataDir + '\\\\config.json', dst: outside, seen: { size: 0, mtimeMs: 0 } }).then(() => 'accepted!', (e) => String(e));
        return JSON.stringify({ gone, refused, refusedWrite, refusedCopy });
      })()`),
    );
  },

  async settings(app) {
    console.log("ready:", await openDefaultChronicle(app));
    console.log("open:", await app.click("Paramètres"));
    await wait(500);
    console.log(await app.evaluate(`document.querySelector('.settings')?.innerText`));
    console.log("save:", await app.click("Enregistrer"));
    console.log("back to chronicle:", await app.waitFor(`!!document.querySelector('.where-now')`));
    // Saving rebuilds the game modules, which may re-run the update on opening: let it finish.
    await waitChronicleIdle(app);
    console.log("open game settings:", await openGameSettings(app));
    console.log(await app.evaluate(`document.querySelector('.settings')?.innerText`));
    console.log("save:", await app.click("Enregistrer"));
    console.log(
      "back to the chronicle:",
      await app.waitFor(`!document.querySelector('.settings') && !!document.querySelector('.chronicle-header')`),
    );
    console.log("focus after save:", await app.evaluate("document.activeElement?.outerHTML.slice(0, 60)"));
  },

  async gamesettings(app) {
    await app.waitFor(HUB_READY, 60_000);
    const open = async () => {
      const opened = await app.evaluate(`(() => {
        const b = document.querySelector('button[aria-label^="Paramètres"][aria-label*="Skyrim"]');
        if (!b) return 'missing';
        b.focus();
        b.click();
        return b.getAttribute('aria-label');
      })()`);
      await app.waitFor(`!!document.querySelector('.settings')`, 5_000);
      return opened;
    };
    const layout = async (position) => {
      await app.evaluate(`scrollTo(0, ${position === "end" ? "document.body.scrollHeight" : 0})`);
      await wait(200);
      return app.evaluate(`JSON.stringify((() => {
        const bar = document.querySelector('.settings-actions').getBoundingClientRect();
        const menu = document.querySelector('.bottom-nav').getBoundingClientRect();
        const lastCard = [...document.querySelectorAll('.settings > .card')].at(-1).getBoundingClientRect();
        return {
          scrollY: Math.round(scrollY),
          barAboveMenu: Math.round(menu.top - bar.bottom),
          isLastCardClear: lastCard.bottom <= bar.top,
          scrollPadding: getComputedStyle(document.documentElement).scrollPaddingBottom,
          barAndMenu: Math.round(bar.height + menu.height) + 'px',
        };
      })())`);
    };
    const autoUpdate = `document.querySelector('.settings input[type=checkbox]')`;
    /** Up to the question only: never answers yes. */
    const checkCleanUp = async () => {
      const card = `document.getElementById('backups-heading').parentElement`;
      const button = `${card}.querySelector('button')`;
      // Shown once the copies are measured.
      const size = `${card}.querySelector('p:not(.muted, .status, .error)')?.textContent`;
      await app.waitFor(`!!${size}`, 30_000);
      if ((await app.evaluate(size)).startsWith("Aucune copie")) {
        console.log("clean-up: skipped, there is no copy yet; button locked:", await app.evaluate(`${button}.getAttribute('aria-disabled')`));
        return;
      }
      await app.waitFor(`${button}.getAttribute('aria-disabled') === 'false'`, 30_000);
      await app.evaluate(`${button}.focus(); ${button}.click()`);
      await wait(200);
      console.log("clean-up focus kept:", await app.evaluate(`document.activeElement === ${button}`));
      await app.waitFor(`${button}.getAttribute('aria-disabled') === 'false'`, 300_000);
      console.log("clean-up:", await app.evaluate(`JSON.stringify((() => {
        const d = document.querySelector('dialog[open]');
        return d
          ? { role: d.getAttribute('role'), named: !!d.getAttribute('aria-labelledby'), described: !!d.getAttribute('aria-describedby'), focus: document.activeElement?.textContent }
          : { status: ${card}.querySelector('[role=status]').textContent };
      })())`));
      if (!(await app.evaluate(`!!document.querySelector('dialog[open]')`))) return;
      console.log("clean-up audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
      await app.evaluate(`document.querySelector('dialog[open] button.ghost').click()`);
      await wait(200);
      console.log("clean-up focus after cancel:", await app.evaluate(`document.activeElement?.textContent`));
    };
    const checkLayout = async (label) => {
      console.log(`${label}, top:`, await layout("top"));
      console.log(`${label}, end:`, await layout("end"));
    };

    console.log("open:", await open());
    await checkLayout("wide");
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    // The app settings stay mounted, hidden, when the diagnostics lead here: a stand-in for
    // their bar, removed right after, must not take the scroll padding away.
    await app.evaluate(`document.body.insertAdjacentHTML('beforeend', '<div id="smoke-hidden" hidden><div class="settings-actions"></div></div>')`);
    console.log("with a hidden bar:", await app.evaluate(`getComputedStyle(document.documentElement).scrollPaddingBottom`));
    await app.evaluate(`document.getElementById('smoke-hidden').remove()`);
    await app.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 600, deviceScaleFactor: 1, mobile: false });
    await wait(300);
    await checkLayout("narrow");
    await layout("top");
    // The folders and their help name the Windows user: left out of the picture, not of the layout.
    await app.evaluate(`document.head.insertAdjacentHTML('beforeend', '<style id="smoke-redact">.settings .text-input, .settings .text-input ~ .muted { visibility: hidden }</style>')`);
    const exposed = await app.evaluate(`[...document.querySelectorAll('.settings .text-input, .settings .text-input ~ .muted')].filter((e) => getComputedStyle(e).visibility !== 'hidden').length`);
    if (exposed !== 0) throw new Error("The folders are still shown: no screenshot taken.");
    const shot = await app.send("Page.captureScreenshot", { format: "png" });
    await app.evaluate(`document.getElementById('smoke-redact').remove()`);
    const file = join(tmpdir(), "gamechronicle-game-settings.png");
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    console.log("screenshot:", file);
    await app.send("Emulation.clearDeviceMetricsOverride");
    await checkCleanUp();

    const before = await app.evaluate(`${autoUpdate}.checked`);
    await app.evaluate(`${autoUpdate}.click()`);
    console.log("changed:", (await app.evaluate(`${autoUpdate}.checked`)) !== before);
    console.log("cancel:", await app.click("Annuler"));
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
    console.log("focus after cancel:", await app.evaluate(`document.activeElement?.getAttribute('aria-label')`));
    await open();
    console.log("change dropped:", (await app.evaluate(`${autoUpdate}.checked`)) === before);
    await app.click("Annuler");
  },

  async diagnostics(app) {
    console.log("ready:", await app.waitFor(HUB_READY, 60_000));
    await app.click("Paramètres");
    await app.waitFor(`!!document.querySelector('.settings')`, 5_000);
    console.log("audit settings:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("open:", await app.click("Ouvrir le diagnostic"));
    await wait(300);
    console.log("focus after open:", await app.evaluate("document.activeElement?.outerHTML.slice(0, 60)"));
    const startedAt = Date.now();
    // Focused first, as a real click would: the button must keep the focus while it works.
    await app.evaluate(`[...document.querySelectorAll('.diagnostics button')][0].focus()`);
    console.log("run:", await app.click("Lancer le diagnostic"));
    const status = `document.querySelector('.diagnostics [role=status]')?.textContent`;
    console.log("done:", await app.waitFor(`/^Diagnostic terminé/.test(${status}) || !!document.querySelector('.diagnostics .error')`, 300_000));
    console.log("seconds:", Math.round((Date.now() - startedAt) / 1000));
    console.log("focus kept:", await app.evaluate("document.activeElement?.textContent"));
    console.log(await app.evaluate(`document.querySelector('.diagnostics').innerText`));
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    // Not clicked: it would replace what the user has in their clipboard.
    console.log("clipboard available:", await app.evaluate(`isSecureContext && !!navigator.clipboard?.writeText`));
    const shot = await app.send("Page.captureScreenshot", { format: "png" });
    const file = join(tmpdir(), "gamechronicle-diagnostics.png");
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    console.log("screenshot:", file);
    console.log("close:", await app.click("Fermer"));
    await wait(300);
    console.log("focus after close:", await app.evaluate("document.activeElement?.id"));
    console.log("test from the settings:", await app.click("Tester la connexion"));
    await app.waitFor(`!!document.querySelector('.connection-test .check')`, 40_000);
    console.log(await app.evaluate(`document.querySelector('.connection-test').innerText`));
    await app.click("Annuler");
  },

  async todos(app) {
    const TEXT = "Tâche de test du smoke";
    const label = (scope) =>
      `[...document.querySelectorAll(${JSON.stringify(`${scope} .todo label`)})].some((l) => l.textContent === ${JSON.stringify(TEXT)})`;
    const focused = () => app.evaluate("document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.outerHTML.slice(0, 80)");
    console.log("chronicle opened:", await openDefaultChronicle(app));
    console.log("ready:", await app.waitFor(`!!document.querySelector('.todo-card')`, 60_000));
    console.log("status:", await app.evaluate(`document.querySelector('.status')?.textContent ?? null`));
    // React only sees a value set through the native setter followed by an input event.
    await app.evaluate(`(() => {
      const input = document.querySelector('#todo-content > .todo-form input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(TEXT)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    console.log("add:", await app.click("Ajouter la tâche"));
    await wait(300);
    console.log("in section:", await app.evaluate(label(".todo-card")));
    console.log("on an episode card:", await app.evaluate(label(".episode")));
    console.log("audit with a task:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("edit:", await app.click(`Modifier la tâche : ${TEXT}`));
    await wait(200);
    console.log("focus in edit form:", await focused());
    console.log("audit while editing:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("cancel:", await app.click("Annuler la modification"));
    await wait(200);
    console.log("focus after cancel:", await focused());
    console.log("tick:", await app.evaluate(`(() => {
      const l = [...document.querySelectorAll('.todo-card .todo label')].find((l) => l.textContent === ${JSON.stringify(TEXT)});
      document.getElementById(l.htmlFor).click();
      return 'ok';
    })()`));
    await wait(300);
    console.log("in done list:", await app.evaluate(label(".todo-done")));
    console.log("focus after tick:", await focused());
    await app.evaluate(`document.querySelector('.todo-done').open = true`);
    console.log("delete:", await app.click(`Supprimer la tâche : ${TEXT}`));
    await wait(200);
    console.log("focus on confirm:", await focused());
    console.log("confirm:", await app.click(`Confirmer la suppression de la tâche : ${TEXT}`));
    await wait(300);
    console.log("gone:", !(await app.evaluate(label(""))));
    console.log("focus after delete:", await focused());
  },

  async threads(app) {
    const focused = () => app.evaluate("(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)?.split(':')[0]");
    const state = () => app.evaluate(`JSON.stringify({
      shown: document.querySelectorAll('.where-now > ul > li').length,
      removed: document.querySelectorAll('.threads-removed li').length,
    })`);
    console.log("chronicle opened:", await openDefaultChronicle(app));
    const first = await app.evaluate(`document.querySelector('.where-now > ul > li > span')?.textContent ?? null`);
    if (first === null) return console.log("no open thread in this chronicle: nothing to test");
    console.log("before:", await state());
    console.log("remove:", await app.click(`Retirer du statut : ${first}`));
    await wait(300);
    console.log("after:", await state(), "focus:", await focused());
    await app.evaluate(`document.querySelector('.threads-removed').open = true`);
    console.log("audit with a removed thread:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("put back:", await app.click(`Remettre dans le statut : ${first}`));
    await wait(300);
    const now = await app.evaluate(`document.querySelector('.where-now > ul > li > span')?.textContent ?? null`);
    console.log("after:", await state(), "focus:", await focused(), "same first thread:", now === first);
  },

  async language(app) {
    // Driven by selectors, not by labels: the labels change with the language.
    const openSettings = async () => {
      // It waits while the update that runs on opening a chronicle is in progress.
      await app.waitFor(`!${NAV_SETTINGS}.matches('${WAITING}')`, 60_000);
      await app.evaluate(`${NAV_SETTINGS}.click()`);
      return app.waitFor(`!!document.querySelector('#ui-language')`, 5_000);
    };
    const chooseAndSave = (language) =>
      app.evaluate(`(() => {
        const select = document.querySelector('#ui-language');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(language)});
        select.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('.settings .actions button').click();
        return 'ok';
      })()`);
    const state = () =>
      app.evaluate(`JSON.stringify({
        lang: document.documentElement.lang,
        settingsButton: document.getElementById('nav-settings')?.textContent,
        h1: document.querySelector('main h1')?.textContent,
      })`);
    console.log("ready:", await app.waitFor(`!!document.querySelector('.where-now') || !!document.querySelector('.tiles')`));
    console.log("open:", await openSettings());
    const original = await app.evaluate(`document.querySelector('#ui-language').value`);
    const options = await app.evaluate(
      `JSON.stringify([...document.querySelectorAll('#ui-language option')].map((o) => o.lang + ' ' + o.textContent))`,
    );
    console.log("original:", original, "options:", options);
    console.log("switch to English:", await chooseAndSave("en"));
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
    console.log("after:", await state());
    console.log("audit in English:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    console.log("open again:", await openSettings());
    console.log("back to", original, await chooseAndSave(original));
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
    console.log("restored:", await state());
  },

  async appearance(app) {
    const openSettings = async () => {
      await app.waitFor(`!${NAV_SETTINGS}.matches('${WAITING}')`, 60_000);
      await app.evaluate(`${NAV_SETTINGS}.click()`);
      return app.waitFor(`!!document.querySelector('input[name=theme]')`, 5_000);
    };
    // Radio indexes in the order of THEMES, PALETTES and TEXT_SIZES; returns the indexes
    // checked before.
    const choose = (indexes) =>
      app.evaluate(`(() => {
        const groups = ['theme', 'palette', 'text-size'].map((name) => [...document.querySelectorAll('input[name="' + name + '"]')]);
        const before = groups.map((radios) => radios.findIndex((r) => r.checked));
        groups.forEach((radios, i) => radios[${JSON.stringify(indexes)}[i]].click());
        document.querySelector('.settings .actions button').click();
        return JSON.stringify(before);
      })()`);
    const state = () =>
      app.evaluate(`JSON.stringify({
        theme: document.documentElement.dataset.theme,
        palette: document.documentElement.dataset.palette,
        rootFontPx: getComputedStyle(document.documentElement).fontSize,
        background: getComputedStyle(document.documentElement).backgroundColor,
        // True when the sidebar (search, contents, quests) sits left of the story.
        sidebarBeside: (() => {
          const side = document.querySelector('.chronicle-sidebar')?.getBoundingClientRect();
          const main = document.querySelector('.chronicle-main')?.getBoundingClientRect();
          return !!side && !!main && side.right <= main.left;
        })(),
      })`);
    console.log("ready:", await openDefaultChronicle(app));
    console.log("before:", await state());
    console.log("open:", await openSettings());
    console.log("settings audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    const tryOut = async (label, indexes, fileSuffix) => {
      const before = JSON.parse(await choose(indexes));
      await app.waitFor(`!document.querySelector('.settings')`, 5_000);
      await wait(500);
      console.log(`${label}:`, await state());
      console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
      const shot = await app.send("Page.captureScreenshot", { format: "png" });
      const file = join(tmpdir(), `gamechronicle-appearance-${fileSuffix}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      console.log("screenshot:", file);
      console.log("open again:", await openSettings());
      return before;
    };
    const before = await tryOut("light, frost, 150 %", [1, 1, 5], "large");
    await tryOut("dark, blood, 50 %", [2, 3, 0], "small");
    await choose(before);
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
    console.log("restored:", await state());
  },

  /** Screenshots of the hub (wide banners, then the table) and of a chronicle, in the temp folder. */
  async screens(app) {
    const shoot = async (name) => {
      const shot = await app.send("Page.captureScreenshot", { format: "png" });
      const file = join(tmpdir(), `gamechronicle-${name}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      console.log("screenshot:", file);
    };
    const setTileStyle = async (index) => {
      await app.evaluate(`${NAV_SETTINGS}.click()`);
      await app.waitFor(`!!document.querySelector('input[name=tile-style]')`, 5_000);
      const before = await app.evaluate(`(() => {
        const radios = [...document.querySelectorAll('input[name=tile-style]')];
        const before = radios.findIndex((r) => r.checked);
        radios[${index}].click();
        document.querySelector('.settings .actions button').click();
        return before;
      })()`);
      await app.waitFor(`!document.querySelector('.settings')`, 5_000);
      return before;
    };
    const tab = (name) => app.evaluate(`document.getElementById('hub-tab-${name}')?.click()`).then(() => wait(1_000));
    await app.waitFor(HUB_READY, 60_000);
    await wait(1_000);
    await shoot("hub");
    // Keyboard focus on a tile's first action: the icons over the blurred image.
    await app.evaluate(`document.querySelector('.tile-actions .icon-button')?.focus({ focusVisible: true })`);
    await wait(500);
    await shoot("hub-actions");
    await tab("unsupported");
    await shoot("hub-unsupported");
    await tab("enabled");
    const before = await setTileStyle(1);
    await wait(1_000);
    await shoot("hub-table");
    await tab("unsupported");
    await shoot("hub-table-unsupported");
    await tab("enabled");
    await setTileStyle(before);
    // A game's page beside the sidebar, then one of its chronicles in the same panel.
    await app.evaluate(`document.getElementById('game-skyrim-se')?.click()`);
    await app.waitFor(PARTIES_OR_CHRONICLE, 60_000);
    await wait(1_000);
    await shoot("game-page");
    // The sidebar scrolls: the focus ring of its filter must not be cut off.
    await app.evaluate(`document.querySelector('.game-nav-filter input')?.focus({ focusVisible: true })`);
    await wait(300);
    await shoot("game-page-filter");
    await app.evaluate(`(document.querySelector('.character.is-default') ?? document.querySelector('.character'))?.click()`);
    console.log("chronicle opened:", await waitChronicleIdle(app));
    await wait(500);
    await shoot("chronicle");
  },

  async services(app) {
    const server = await startFakeServer();
    /** Types in a field or picks in a list, the way React sees it. */
    const fill = async (selector, value) => {
      await app.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const isList = el.tagName === 'SELECT';
        Object.getOwnPropertyDescriptor((isList ? HTMLSelectElement : HTMLInputElement).prototype, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event(isList ? 'change' : 'input', { bubbles: true }));
      })()`);
      await wait(300);
    };
    const text = (selector) => app.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
    const hasKey = `document.querySelector('#server-key-state')?.textContent.includes('est enregistrée')`;
    try {
      await app.waitFor(HUB_READY, 60_000);
      await app.evaluate(`${NAV_SETTINGS}.click()`);
      await app.waitFor(`!!document.querySelector('#service')`);
      console.log("services:", await app.evaluate(`[...document.querySelector('#service').options].map((o) => o.text + (o.selected ? ' *' : '')).join(' | ')`));
      await fill("#service", "custom");
      await fill("#server-url", server.url);
      await fill("#server-key", "smoke-test-key");
      console.log("save the key:", await app.click("Enregistrer la clé"), await app.waitFor(hasKey, 5_000));
      console.log("find models:", await app.click("Chercher les modèles"), await app.waitFor(`!!document.querySelector('select#server-model')`, 10_000));
      await fill("select#server-model", "test-model");
      console.log("context:", await app.evaluate(`document.querySelector('#server-context').value`));
      console.log("test:", await app.click("Tester la connexion"), await app.waitFor(`!!document.querySelector('.connection-test .check')`, 20_000), await text(".connection-test .check"));
      console.log("key received:", [...server.keys].join());
      console.log("audit:", await app.evaluate(A11Y_AUDIT));
      console.log("remove the key:", await app.click("Supprimer la clé"), await app.waitFor(`!${hasKey}`, 5_000), "focus:", await app.evaluate("document.activeElement.id"));
      await fill("#server-url", "http://example.invalid/v1");
      console.log("warning:", await text(".field .error"));
      await app.click("Enregistrer");
      console.log("confirmation:", await app.waitFor(`!!document.querySelector('dialog[open]')`, 5_000), await text("dialog[open]"));
      console.log("audit:", await app.evaluate(A11Y_AUDIT));
      await app.evaluate(`document.querySelector('dialog[open] button')?.click()`);
      await wait(500);
      console.log("focus after:", await text(":focus"));
      console.log("leave:", await app.click("Annuler"), await app.waitFor(HUB_READY, 10_000));
    } finally {
      server.stop();
    }
  },

  async about(app) {
    await app.waitFor(HUB_READY, 60_000);
    await app.evaluate(`${NAV_SETTINGS}.click()`);
    await app.waitFor(`!!document.querySelector('.about-links')`);
    await app.evaluate(`document.getElementById('about-title').scrollIntoView()`);
    await wait(500);
    console.log(await app.evaluate(`document.getElementById('about-title').parentElement.innerText`));
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    const shot = await app.send("Page.captureScreenshot", { format: "png" });
    const file = join(tmpdir(), "gamechronicle-about.png");
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    console.log("screenshot:", file);
  },

  async quickaccess(app) {
    await app.waitFor(HUB_READY, 60_000);
    await app.evaluate(`${NAV_SETTINGS}.click()`);
    await app.waitFor(`!!document.querySelector('.settings-nav')`);
    const LAYOUT = `(() => {
      const nav = document.querySelector('.settings-nav').getBoundingClientRect();
      const main = document.querySelector('.settings-main').getBoundingClientRect();
      const bar = document.querySelector('.settings-actions').getBoundingClientRect();
      const menu = document.querySelector('.bottom-nav').getBoundingClientRect();
      return JSON.stringify({
        width: innerWidth,
        isBeside: nav.right <= main.left,
        isAbove: nav.bottom <= main.top,
        barAboveMenu: Math.round(menu.top - bar.bottom),
        // What Tab scrolling keeps clear at the bottom, against the bar and the menu.
        scrollPadding: getComputedStyle(document.documentElement).scrollPaddingBottom,
        barAndMenu: Math.round(bar.height + menu.height) + 'px',
        smallestLink: Math.min(...[...document.querySelectorAll('.settings-nav button')].map((b) => Math.round(b.getBoundingClientRect().height))),
      });
    })()`;
    // Each link: the section at the top of the window, holding the focus, the actions in view.
    const visit = async () => {
      const links = JSON.parse(await app.evaluate(`JSON.stringify([...document.querySelectorAll('.settings-nav button')].map((b) => b.textContent))`));
      for (const [i, link] of links.entries()) {
        await app.evaluate(`document.querySelectorAll('.settings-nav button')[${i}].click()`);
        await wait(200);
        console.log(link, await app.evaluate(`JSON.stringify({
          focus: document.activeElement?.id,
          top: Math.round(document.activeElement?.getBoundingClientRect().top),
          nav: Math.round(document.querySelector('.settings-nav').getBoundingClientRect().top),
          bar: Math.round(innerHeight - document.querySelector('.settings-actions').getBoundingClientRect().bottom),
        })`));
      }
    };
    console.log("layout:", await app.evaluate(LAYOUT));
    await visit();
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    // A long error message makes the bar taller: the scroll padding must follow it. The
    // message is a stand-in added to the page and removed right after.
    await app.evaluate(`(() => {
      const p = document.createElement('p');
      p.id = 'smoke-error';
      p.textContent = 'Lorem ipsum dolor sit amet. '.repeat(12);
      document.querySelector('.settings-actions').prepend(p);
    })()`);
    await wait(300);
    console.log("with an error:", await app.evaluate(LAYOUT));
    await app.evaluate(`document.getElementById('smoke-error').remove()`);
    await wait(300);
    await app.evaluate(`document.querySelectorAll('.settings-nav button')[1].click()`);
    await wait(300);
    const shot = await app.send("Page.captureScreenshot", { format: "png" });
    const file = join(tmpdir(), "gamechronicle-quick-access.png");
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    console.log("screenshot:", file);
    // A narrow window: the quick access goes above the sections.
    await app.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 800, deviceScaleFactor: 1, mobile: false });
    await wait(300);
    console.log("narrow layout:", await app.evaluate(LAYOUT));
    await visit();
    await app.send("Emulation.clearDeviceMetricsOverride");
    console.log("cancel:", await app.evaluate(`[...document.querySelectorAll('.settings-actions button')].at(-1).click()`));
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
  },

  async settingssearch(app) {
    await app.waitFor(HUB_READY, 60_000);
    await app.evaluate(`${NAV_SETTINGS}.click()`);
    await app.waitFor(`!!document.getElementById('settings-search')`);
    console.log("ctrl+F:", await app.evaluate(`(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
      return document.activeElement?.id;
    })()`));
    const search = async (query) => {
      await app.evaluate(`(() => {
        const input = document.getElementById('settings-search');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(query)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      // Past the pause before the count is read out.
      await wait(1_000);
      return JSON.parse(await app.evaluate(`(() => {
        const isVisible = (e) => !e.closest('[hidden]');
        const main = document.querySelector('.settings-main');
        return JSON.stringify({
          query: ${JSON.stringify(query)},
          sections: [...main.children].filter((e) => e.id && isVisible(e)).map((e) => e.id),
          settings: [...main.querySelectorAll('.subgroup, .field')].filter(isVisible).length,
          links: [...document.querySelectorAll('.settings-nav li')].filter(isVisible).map((l) => l.textContent),
          isNavShown: isVisible(document.querySelector('.settings-nav')),
          marks: [...document.querySelectorAll('.settings mark')].filter(isVisible).map((m) => m.textContent),
          shownText: document.querySelector('.settings-results')?.textContent,
          announced: document.querySelector('.settings .search [role=status]')?.textContent,
          isActionsShown: isVisible(document.querySelector('.settings-actions')),
        });
      })()`));
    };
    console.log(await search("sombre"));
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    const shot = await app.send("Page.captureScreenshot", { format: "png" });
    const file = join(tmpdir(), "gamechronicle-settings-search.png");
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    console.log("screenshot:", file);
    console.log(await search("apparence"));
    console.log(await search("clé"));
    console.log(await search("zzzz"));
    console.log("escape:", await app.evaluate(`(() => {
      const input = document.getElementById('settings-search');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return new Promise((resolve) => setTimeout(() => resolve(JSON.stringify({
        value: input.value,
        hidden: document.querySelectorAll('.settings [hidden]').length,
        marks: document.querySelectorAll('.settings mark').length,
      })), 200));
    })()`));
    console.log("cancel:", await app.evaluate(`[...document.querySelectorAll('.settings-actions button')].at(-1).click()`));
    await app.waitFor(`!document.querySelector('.settings')`, 5_000);
  },

  async tray(app) {
    await app.waitFor(`!!document.querySelector('.hub')`);
    const pid = app.child.pid;
    const option = `[...document.querySelectorAll('.settings label')].find((l) => l.textContent.includes('zone de notification'))?.querySelector('input')`;
    const setOption = async (isOn) => {
      console.log("open settings:", await app.click("Paramètres"));
      await app.waitFor(`!!(${option})`, 5_000);
      await app.evaluate(`(() => { const box = ${option}; if (box.checked !== ${isOn}) box.click(); return box.checked; })()`);
      console.log("option:", await app.evaluate(`${option}.checked`), "described:", await app.evaluate(`!!document.getElementById(${option}.getAttribute('aria-describedby'))`));
      if (isOn) console.log("audit:", await app.evaluate(A11Y_AUDIT));
      console.log("save:", await app.click("Enregistrer"));
      await app.waitFor(`!document.querySelector('.settings')`, 5_000);
    };
    await setOption(true);
    await wait(1_000);
    console.log("window before:", appWindow(pid, "state"));
    console.log("close button:", appWindow(pid, "close"));
    await wait(1_500);
    console.log("after close:", appWindow(pid, "state"), "app running:", app.child.exitCode === null, "page answers:", await app.evaluate("1 + 1"));
    const second = spawn(EXE, [], { stdio: "ignore" });
    const secondExit = new Promise((resolve) => second.on("exit", resolve));
    console.log("second launch ended:", await Promise.race([secondExit.then(() => true), wait(10_000).then(() => false)]));
    await wait(1_000);
    console.log("after second launch:", appWindow(pid, "state"));
    await setOption(false);
    await wait(500);
    const exit = new Promise((resolve) => app.child.on("exit", resolve));
    // What the icon's "Quitter" sends; nothing is updating, so the app quits at once.
    await app.evaluate(`window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'tray', payload: 'quit' }).then(() => 'sent', (e) => String(e))`);
    console.log("quit:", await Promise.race([exit.then(() => true), wait(10_000).then(() => false)]));
  },

  async notifications(app) {
    await app.waitFor(`!!document.querySelector('.hub')`);
    const pid = app.child.pid;
    const section = `[...document.querySelectorAll('.settings fieldset')].find((f) => f.querySelector('legend')?.textContent === 'Notifications Windows')`;
    const invoke = (command, args) =>
      app.evaluate(`window.__TAURI_INTERNALS__.invoke('${command}', ${JSON.stringify(args)}).then((r) => JSON.stringify(r ?? 'ok'), (e) => 'refused: ' + String(e))`);
    console.log("open settings:", await app.click("Paramètres"));
    await app.waitFor(`!!(${section})`, 5_000);
    console.log("switches:", await app.evaluate(`JSON.stringify([...(${section}).querySelectorAll('input[type=checkbox]')].map((b) => b.parentElement.textContent + ': ' + b.checked))`));
    console.log("audit:", await app.evaluate(A11Y_AUDIT));
    console.log("state:", await invoke("notification_state", {}));
    console.log("test:", await app.click("Envoyer une notification d'essai"));
    await app.waitFor(`!!(${section}).querySelector('p.status')`, 10_000);
    console.log("result:", await app.evaluate(`(${section}).querySelector('[role=status]').textContent`));
    console.log("malformed tag:", await invoke("show_notification", { notice: { tag: "a b", title: "x", body: "y" } }));
    console.log("test taken away:", await invoke("hide_notification", { tag: "test" }));
    console.log("cancel:", await app.click("Annuler"));
    const inView = `JSON.stringify({ visibility: document.visibilityState, focus: document.hasFocus() })`;
    console.log("shown:", await app.evaluate(inView));
    console.log(appWindow(pid, "minimize"));
    await wait(1_500);
    console.log("minimized:", await app.evaluate(inView));
    console.log(appWindow(pid, "restore"));
    await wait(1_500);
    console.log("restored:", await app.evaluate(inView));
  },

  async stop(app) {
    console.log("ready:", await openDefaultChronicle(app));
    console.log("regenerate:", await app.click("Tout régénérer"), await app.click("Confirmer"));
    console.log("work screen:", await app.waitFor(`!!document.querySelector('.wip')`, 15_000));
    await wait(2_000);
    console.log("during:", await app.evaluate(BUTTON_STATE));
    console.log("focus during:", await app.evaluate("document.activeElement?.textContent"));
    console.log("audit:", JSON.parse(await app.evaluate(A11Y_AUDIT)));
    // The work screen alone: the header above it names the character. Without it, no
    // capture at all: one without a clip would take the whole page.
    const clip = await app.evaluate(`(() => {
      const box = document.querySelector('.wip')?.getBoundingClientRect();
      if (!box?.width || !box.height) return null;
      return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height, scale: 1 };
    })()`);
    if (clip) {
      const shot = await app.send("Page.captureScreenshot", { format: "png", clip });
      const fileName = "gamechronicle-work-screen.png";
      writeFileSync(join(tmpdir(), fileName), Buffer.from(shot.data, "base64"));
      console.log("screenshot, in the temp folder:", fileName);
    } else {
      console.log("screenshot: none, the work screen is gone");
    }
    console.log("stop:", await app.click("Stop"));
    console.log("restored:", await app.waitFor(`!document.querySelector('.wip') && document.body.innerText.includes('restaurée')`, 20_000));
    console.log("after:", await app.evaluate(BUTTON_STATE));
  },
};

if (!scenarios[scenario]) {
  console.error(`Unknown scenario "${scenario}". Known: ${Object.keys(scenarios).join(", ")}`);
  process.exit(1);
}

const { child, page } = await launch();
const app = connect(page);
app.child = child;
try {
  await app.opened;
  await app.send("Runtime.enable");
  await app.send("Log.enable");
  await app.send("Page.enable");
  await scenarios[scenario](app);
  if (app.logs.length) console.log("\n--- console / errors ---\n" + app.logs.join("\n"));
} finally {
  app.ws.close();
  if (!keepOpen) child.kill();
}
