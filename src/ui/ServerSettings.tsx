import { useEffect, useRef, useState } from "react";
import type { Io } from "../core/io";
import { listServerModels, type ServerModel } from "../core/server";
import {
  isUnencrypted,
  MIN_CONTEXT,
  parseServerUrl,
  type ServerId,
  type ServerSettings as Settings,
  type ServerWriter,
} from "../core/services";
import { ConnectionTest } from "./ConnectionTest";
import { Found } from "./Highlighted";
import { errorText } from "./i18n";
import { useI18n } from "./i18n/context";

const CONTEXT_STEP = 1024;
/** Value of the list's last entry: a model typed by hand. */
const OTHER = "";

interface Props {
  io: Io;
  id: ServerId;
  settings: Settings;
  /** An update is running: the service is already at work. */
  isBusy: boolean;
  onChange: (change: Partial<Settings>) => void;
  /** The models listed by the server, offered as choices; none until "Chercher les modèles". */
  onModelsListed: (ids: string[]) => void;
}

/** The access key of a server: it goes to Windows' credential store and never comes back. */
function KeyField({ io, url }: { io: Io; url: string | null }) {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let isCurrent = true;
    setHasKey(false);
    setIsFailed(false);
    if (url) io.hasServerKey?.(url).then((found) => isCurrent && setHasKey(found), () => isCurrent && setIsFailed(true));
    return () => {
      isCurrent = false;
    };
  }, [io, url]);

  const keep = async (next: string | null) => {
    if (!url || !io.setServerKey) return;
    try {
      await io.setServerKey(url, next);
      setHasKey(next !== null);
      setKey("");
      setIsFailed(false);
    } catch {
      setIsFailed(true);
    }
  };

  const remove = async () => {
    // Its button goes away with the key: the focus goes to the field.
    field.current?.focus();
    await keep(null);
  };

  const isEmpty = !url || key.trim() === "";
  return (
    <div className="field">
      <label htmlFor="server-key"><Found text={t.service.key} /></label>
      <input
        ref={field}
        id="server-key"
        type="password"
        className="text-input"
        autoComplete="off"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        aria-describedby="server-key-help server-key-state"
      />
      <span className="muted" id="server-key-help"><Found text={t.service.keyHelp} /></span>
      <span className="muted" id="server-key-state" role="status">
        {isFailed ? t.service.keyFailed : hasKey ? t.service.keySaved : t.service.keyNone}
      </span>
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus once the key is saved. */}
        <button type="button" className="ghost" aria-disabled={isEmpty} onClick={() => !isEmpty && keep(key)}>
          <Found text={t.service.saveKey} />
        </button>
        {hasKey && (
          <button type="button" className="ghost" onClick={remove}>{t.service.removeKey}</button>
        )}
      </div>
    </div>
  );
}

/** Address, key, model and context of a writing server. Saved with the settings, the key apart. */
export function ServerSettings({ io, id, settings, isBusy, onChange, onModelsListed }: Props) {
  const { t } = useI18n();
  const [models, setModels] = useState<ServerModel[]>([]);
  const [isTyped, setIsTyped] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [found, setFound] = useState("");
  const [isContextKnown, setIsContextKnown] = useState(false);
  /** Set by hand since the screen opened: what the server says no longer replaces it. */
  const isContextTyped = useRef(false);

  const url = parseServerUrl(settings.url);
  /** An answer from an address changed since is of no use. */
  const currentUrl = useRef(url);
  useEffect(() => {
    currentUrl.current = url;
  }, [url]);
  /** Gone when another service is chosen: its answers no longer reach the settings. */
  const isActive = useRef(true);
  useEffect(() => {
    isActive.current = true;
    return () => {
      isActive.current = false;
    };
  }, []);
  const model = settings.model.trim();
  const writer: ServerWriter = { service: id, url: url ?? "", model, contextTokens: settings.contextTokens };

  // Another address offers other models.
  useEffect(() => {
    setModels([]);
    onModelsListed([]);
    setFound("");
    setIsContextKnown(false);
    // A new address empties the list; a new callback from the settings does not.
  }, [url]);

  const useContextOf = (list: ServerModel[], chosen: string) => {
    const known = list.find((m) => m.id === chosen)?.contextTokens;
    if (known === undefined || isContextTyped.current) return;
    setIsContextKnown(true);
    onChange({ contextTokens: known });
  };

  const chooseModel = (chosen: string) => {
    setIsTyped(chosen === OTHER);
    setIsContextKnown(false);
    onChange({ model: chosen });
    useContextOf(models, chosen);
  };

  const search = async () => {
    if (!url || isSearching) return;
    setIsSearching(true);
    setFound(t.service.findingModels);
    try {
      const list = await listServerModels(io, writer);
      if (!isActive.current || currentUrl.current !== url) return;
      setModels(list);
      onModelsListed(list.map((m) => m.id));
      setIsTyped(model !== "" && !list.some((m) => m.id === model));
      setFound(t.service.modelsFound(list.length));
      useContextOf(list, model);
    } catch (error) {
      if (currentUrl.current === url) setFound(errorText(t, error));
    } finally {
      setIsSearching(false);
    }
  };

  /** A model that has just answered is in memory: local servers then tell its context. */
  const readContext = async () => {
    try {
      useContextOf(await listServerModels(io, writer), model);
    } catch {
      // Only a help: the size stays as it is.
    }
  };

  const isListed = models.length > 0;
  return (
    <>
      <div className="field">
        <label htmlFor="server-url"><Found text={t.service.url} /></label>
        <input
          id="server-url"
          className="text-input"
          inputMode="url"
          spellCheck={false}
          value={settings.url}
          onChange={(e) => onChange({ url: e.target.value })}
          placeholder="http://localhost:1234/v1"
          aria-describedby="server-url-help"
        />
        <span className="muted" id="server-url-help"><Found text={t.service.urlHelp} /></span>
        <span role="status">
          {isUnencrypted(settings.url) && url && <span className="error">{t.service.unencrypted}</span>}
        </span>
      </div>

      {io.setServerKey && <KeyField io={io} url={url} />}

      <div className="field">
        <label htmlFor="server-model"><Found text={t.service.model} /></label>
        {isListed && (
          <select
            id="server-model"
            className="text-input"
            value={isTyped ? OTHER : model}
            onChange={(e) => chooseModel(e.target.value)}
          >
            {!isTyped && !model && <option value={OTHER} disabled>{t.service.chooseModel}</option>}
            {models.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
            <option value={OTHER}>{t.service.otherModel}</option>
          </select>
        )}
        {(!isListed || isTyped) && (
          <input
            id={isListed ? undefined : "server-model"}
            className="text-input"
            spellCheck={false}
            value={settings.model}
            onChange={(e) => onChange({ model: e.target.value })}
            aria-label={isListed ? t.settings.modelId : undefined}
          />
        )}
        <div className="actions">
          <button type="button" className="ghost" aria-disabled={!url || isSearching} onClick={search}>
            <Found text={t.service.findModels} />
          </button>
        </div>
        <span className="muted" role="status">{found}</span>
      </div>

      <div className="field">
        <label htmlFor="server-context"><Found text={t.service.context} /></label>
        <input
          id="server-context"
          type="number"
          className="text-input"
          min={MIN_CONTEXT}
          step={CONTEXT_STEP}
          value={settings.contextTokens || ""}
          onChange={(e) => {
            isContextTyped.current = true;
            setIsContextKnown(false);
            onChange({ contextTokens: Math.floor(Number(e.target.value)) });
          }}
          aria-describedby="server-context-help server-context-source"
        />
        <span className="muted" id="server-context-help"><Found text={t.service.contextHelp} /></span>
        <span className="muted" id="server-context-source" role="status">
          {isContextKnown && t.service.contextFromServer}
        </span>
      </div>

      <ConnectionTest io={io} writer={writer} isBusy={isBusy} onAnswer={readContext} />
    </>
  );
}
