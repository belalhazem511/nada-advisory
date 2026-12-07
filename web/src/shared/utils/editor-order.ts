/** Orders are stored in the existing visual text store, scoped to each section.
 * Unknown/deleted items are ignored and newly added items append automatically. */
export function resolveOrder(items: readonly string[], saved?: string): string[] {
  const allowed = new Set(items);
  let parsed: unknown;
  try { parsed = JSON.parse(saved ?? 'null'); } catch { parsed = null; }
  const ordered = Array.isArray(parsed) ? [...new Set(parsed.filter((x): x is string => typeof x === 'string' && allowed.has(x)))] : [];
  return [...ordered, ...items.filter(x => !ordered.includes(x))];
}
export function moveItem(items: readonly string[], from: string, to: string): string[] {
  const result = [...items];
  const a = result.indexOf(from), b = result.indexOf(to);
  if (a < 0 || b < 0 || a === b) return result;
  result.splice(b, 0, result.splice(a, 1)[0]);
  return result;
}
export function orderAttributes(editing: boolean, key: string, id: string, items: readonly string[]) {
  return editing && items.length > 1 ? {
    'data-ve-order-group': key, 'data-ve-order-id': id, 'data-ve-order-items': JSON.stringify(items),
  } : {};
}
