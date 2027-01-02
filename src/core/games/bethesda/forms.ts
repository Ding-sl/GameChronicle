/**
 * How a save points to forms (records of the plugins, and what play created).
 *
 * RefID: 3 bytes whose top 2 bits give the kind. 0: 1-based index into the save's form id
 * table; 1: form of the first plugin; 2: form created during play (no record in any plugin).
 */

export interface FormKey {
  plugin: string;
  objectId: number;
}

/** What resolving a form reference of a save needs: its load order and form id table. */
export interface FormTables {
  plugins: string[];
  lightPlugins: string[];
  /** Only for games that have this kind of plugin: elsewhere their index is an ordinary one. */
  mediumPlugins?: string[];
  /** Form ids that RefIDs of type 0 point to (1-based index). */
  formIds: Uint32Array;
}

export const REF_FORM_TABLE = 0;
const REF_FIRST_PLUGIN = 1;
export const MEDIUM_INDEX = 0xfd;
export const LIGHT_INDEX = 0xfe;
const CREATED_INDEX = 0xff;

export const keyOf = ({ plugin, objectId }: FormKey) => `${plugin.toLowerCase()}|${objectId.toString(16)}`;

/**
 * Plugin and object id a RefID points to; null for created or unknown forms. `firstPlugin`
 * stands in for the load order when there is no save at hand.
 */
export function formOfRefId(value: number, tables: FormTables | undefined, firstPlugin?: string): FormKey | null {
  const kind = value >>> 22;
  const payload = value & 0x3fffff;
  if (kind === REF_FIRST_PLUGIN) {
    const plugin = tables?.plugins[0] ?? firstPlugin;
    return plugin ? { plugin, objectId: payload } : null;
  }
  if (kind !== REF_FORM_TABLE || !tables || payload === 0) return null;
  const formId = tables.formIds[payload - 1];
  if (formId === undefined) return null;
  const index = formId >>> 24;
  if (index === CREATED_INDEX) return null;
  if (index === LIGHT_INDEX) return formIn(tables.lightPlugins[(formId >>> 12) & 0xfff], formId & 0xfff);
  if (index === MEDIUM_INDEX && tables.mediumPlugins) {
    return formIn(tables.mediumPlugins[(formId >>> 16) & 0xff], formId & 0xffff);
  }
  return formIn(tables.plugins[index], formId & 0xffffff);
}

const formIn = (plugin: string | undefined, objectId: number): FormKey | null => (plugin ? { plugin, objectId } : null);

/** Variable-size integer: the low 2 bits give the width (1, 2 or 4 bytes). */
export function readVsval(view: DataView, at: number): [value: number, next: number] {
  const width = view.getUint8(at) & 3;
  if (width === 0) return [view.getUint8(at) >> 2, at + 1];
  if (width === 1) return [view.getUint16(at, true) >> 2, at + 2];
  return [view.getUint32(at, true) >>> 2, at + 4];
}
