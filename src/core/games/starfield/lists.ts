/** Adds a value to the list of its key. The list grows in place: a copy for each value takes forever on long ones. */
export function addTo<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}
