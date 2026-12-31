export type TextStyle = {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  hidden?: boolean;
};

export function textStyleKey(key: string): string {
  const parts = key.split('/');
  const n = parts[0] === 'global' ? 1 : 2;
  return [...parts.slice(0, n), 'style:' + parts.slice(n).join('/')].join('/');
}

const VALID_SCOPED_TEXT_KEY =
  /^(home|about|services|private-gallery-tours|contact)\/[a-zA-Z0-9_-]{1,100}\/(.+)$/;

const STRUCTURAL_FIELD_PATTERNS: readonly RegExp[] = [
  /^form\./,
  /^reviews\.card\.kicker$/,
  /^nav\./,
  /^components\.site\./,
  /^end\.link$/,
  /^service\.\d+\.title$/,
  /^components\.editorial\.extra\.(?:2|4)$/,
  /^components\/gallery-v4:[78]$/,
  /^components\.gallery-v4\.extra\.8$/,
  /^components\.perspective-gallery\.extra\.3$/,
  /^app\/page:(?:5|9|20|21|25|29|30)$/,
  /^app\.reviews\.leave\.v2$/,
  /^app\/services\/page:1$/,
  /^app\/private-gallery-tours\/page:(?:3|12)$/,
  /^app\.private-gallery-tours\.page\.extra\.3$/,
];

export function removableText(key: string): boolean {
  const match = VALID_SCOPED_TEXT_KEY.exec(key);
  if (!match) return false;
  const field = match[2];
  if (/^(?:order|style|layout):/.test(field)) return false;
  return !STRUCTURAL_FIELD_PATTERNS.some((pattern) => pattern.test(field));
}

export function validateTextStyle(value: unknown): TextStyle {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw Error('Invalid text format');
  }
  const v = value as Record<string, unknown>;
  const allowed = new Set(['fontSize', 'bold', 'italic', 'align', 'hidden']);
  for (const k of Object.keys(v)) {
    if (!allowed.has(k)) throw Error('Invalid text format');
  }
  const out: TextStyle = {};
  if (v.fontSize !== undefined) {
    if (
      typeof v.fontSize !== 'number' ||
      !Number.isFinite(v.fontSize) ||
      v.fontSize < 10 ||
      v.fontSize > 160
    ) {
      throw Error('Invalid text format');
    }
    out.fontSize = Math.round(v.fontSize * 10) / 10;
  }
  if (v.bold !== undefined) {
    if (typeof v.bold !== 'boolean') throw Error('Invalid text format');
    out.bold = v.bold;
  }
  if (v.italic !== undefined) {
    if (typeof v.italic !== 'boolean') throw Error('Invalid text format');
    out.italic = v.italic;
  }
  if (v.align !== undefined) {
    if (v.align !== 'left' && v.align !== 'center' && v.align !== 'right') {
      throw Error('Invalid text format');
    }
    out.align = v.align;
  }
  if (v.hidden !== undefined) {
    if (typeof v.hidden !== 'boolean') throw Error('Invalid text format');
    out.hidden = v.hidden;
  }
  return out;
}

export function readTextStyle(raw?: string): TextStyle {
  try {
    return raw ? validateTextStyle(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}
