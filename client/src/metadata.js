// What a camera or photo editor wrote inside a picture file: capture date, title, keywords and place.

const utf8 = new TextDecoder();

/** Where `text` (ASCII) next appears in the bytes, or -1. */
function find(bytes, text, from = 0) {
  const first = text.charCodeAt(0);
  for (let at = bytes.indexOf(first, from); at !== -1; at = bytes.indexOf(first, at + 1)) {
    let i = 1;
    while (i < text.length && bytes[at + i] === text.charCodeAt(i)) i++;
    if (i === text.length) return at;
  }
  return -1;
}

const isTiff = (bytes, at) =>
  (bytes[at] === 0x49 && bytes[at + 1] === 0x49) || (bytes[at] === 0x4d && bytes[at + 1] === 0x4d);

/** One table of the camera's data: tag number → its raw bytes and how to read numbers in them. */
function table(bytes, base, offset) {
  const tags = new Map();
  const little = bytes[base] === 0x49;
  const view = new DataView(bytes.buffer, bytes.byteOffset + base, bytes.length - base);
  try {
    const at = offset ?? view.getUint32(4, little);
    const count = view.getUint16(at, little);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      const type = view.getUint16(entry + 2, little);
      const size = ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] ?? 0) * view.getUint32(entry + 4, little);
      const from = base + (size <= 4 ? entry + 8 : view.getUint32(entry + 8, little));
      if (size && from + size <= bytes.length) {
        tags.set(view.getUint16(entry, little), { data: bytes.subarray(from, from + size), little });
      }
    }
  } catch {
    // A table pointing outside the file: keep what was read.
  }
  return tags;
}

const ascii = (tag) => (tag ? utf8.decode(tag.data).split('\0')[0].trim() : '');
const number = (tag, at, size) =>
  new DataView(tag.data.buffer, tag.data.byteOffset + at, size)[size === 2 ? 'getUint16' : 'getUint32'](0, tag.little);

/** Degrees, minutes and seconds, each a fraction, as one signed number. */
function degrees(tag, side) {
  if (!tag || tag.data.length < 24) return null;
  let total = 0;
  for (let i = 0; i < 3; i++) {
    const under = number(tag, i * 8 + 4, 4);
    if (!under) return null;
    total += number(tag, i * 8, 4) / under / 60 ** i;
  }
  return side === 'S' || side === 'W' ? -total : total;
}

/** Finds the camera's tables: at the start of TIFF-like RAW files, after "Exif" elsewhere. */
function exif(bytes) {
  const root = new Map();
  let photo = new Map();
  let gps = new Map();

  let base = -1;
  if (isTiff(bytes, 0)) base = 0;
  else if (find(bytes.subarray(0, 12), 'ftypcrx') === 4) {
    // Canon CR3 keeps each table in a box of its own.
    const head = bytes.subarray(0, 300000);
    const box = (name) => {
      const at = find(head, name);
      return at >= 0 && isTiff(bytes, at + 4) ? table(bytes, at + 4) : new Map();
    };
    return { root: box('CMT1'), photo: box('CMT2'), gps: box('CMT4'), iptc: null };
  } else {
    for (let at = find(bytes, 'Exif\0\0'); at >= 0 && base < 0; at = find(bytes, 'Exif\0\0', at + 1)) {
      if (isTiff(bytes, at + 6)) base = at + 6;
    }
    const png = base < 0 ? find(bytes, 'eXIf') : -1;
    if (png >= 0 && isTiff(bytes, png + 4)) base = png + 4;
  }

  if (base >= 0 && base + 8 <= bytes.length) {
    for (const [key, value] of table(bytes, base)) root.set(key, value);
    const sub = (key) => {
      const tag = root.get(key);
      return tag && tag.data.length >= 4 ? table(bytes, base, number(tag, 0, 4)) : new Map();
    };
    photo = sub(0x8769);
    gps = sub(0x8825);
  }
  return { root, photo, gps, iptc: root.get(0x83bb)?.data ?? null };
}

/** The older IPTC records: title, keywords, place and date. */
function iptc(block) {
  const found = new Map();
  if (!block) return found;
  let text = utf8;
  for (let at = 0; at + 5 <= block.length && block[at] === 0x1c; ) {
    const length = (block[at + 3] << 8) | block[at + 4];
    const value = block.subarray(at + 5, at + 5 + length);
    if (block[at + 1] === 2) {
      // Older programs did not write UTF-8.
      try {
        text = new TextDecoder('utf-8', { fatal: true });
        const read = text.decode(value).trim();
        found.set(block[at + 2], [...(found.get(block[at + 2]) ?? []), read]);
      } catch {
        found.set(block[at + 2], [...(found.get(block[at + 2]) ?? []), new TextDecoder('windows-1250').decode(value).trim()]);
      }
    }
    at += 5 + length;
  }
  return found;
}

/** JPEG and PSD files keep the IPTC records in a Photoshop block. */
function photoshopIptc(bytes) {
  const at = find(bytes, '8BIM\x04\x04');
  if (at < 0) return null;
  const name = bytes[at + 6] + 1;
  const start = at + 6 + name + (name % 2);
  const length = ((bytes[start] << 24) | (bytes[start + 1] << 16) | (bytes[start + 2] << 8) | bytes[start + 3]) >>> 0;
  return bytes.subarray(start + 4, start + 4 + length);
}

const decodeXml = (s) =>
  s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (whole, name) => {
    if (name[0] !== '#') return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()];
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** The XMP text that Lightroom and similar editors write. */
function xmpPackets(bytes) {
  const packets = [];
  for (let at = find(bytes, '<x:xmpmeta'); at >= 0; at = find(bytes, '<x:xmpmeta', at + 1)) {
    const end = find(bytes, '</x:xmpmeta>', at);
    if (end < 0) break;
    packets.push(utf8.decode(bytes.subarray(at, end)));
  }
  return packets.join('\n');
}

/** All values of one XMP property, written either as an element (maybe a list) or as an attribute. */
function property(xml, name) {
  const element = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</${name}>`));
  const raw = element
    ? element[1].includes('<rdf:li')
      ? [...element[1].matchAll(/<rdf:li[^>]*?(?<!\/)>([\s\S]*?)<\/rdf:li>/g)].map((m) => m[1])
      : [element[1]]
    : [xml.match(new RegExp(`\\s${name}=(["'])([\\s\\S]*?)\\1`))?.[2] ?? ''];
  return raw.map((value) => decodeXml(value).trim()).filter(Boolean);
}

/** A written date as YYYY-MM-DD, or ''. Read as text, so the day never shifts with the time zone. */
function day(value) {
  const parts = /^(\d{4})[:-]?(\d\d)[:-]?(\d\d)/.exec(value ?? '');
  if (!parts) return '';
  const [, year, month, date] = parts.map(Number);
  const real = new Date(Date.UTC(year, month - 1, date));
  if (year < 1900 || year > 2100 || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== date) return '';
  return `${parts[1]}-${parts[2]}-${parts[3]}`;
}

/**
 * The series a picture belongs to, judged from its keywords. Their order means nothing, so only a clear
 * case counts: "Series|Name", a series already in the register, or a single keyword.
 */
function seriesOf(keywords, nested, known) {
  const marked = nested.map((k) => /^(?:series|serie|seria)\|([^|]+)/i.exec(k)?.[1]).find(Boolean);
  if (marked) return marked.trim();
  const same = known.filter((series) => series && keywords.some((k) => k.toLowerCase() === series.toLowerCase()));
  if (same.length) return same.length === 1 ? same[0] : '';
  return keywords.length === 1 ? keywords[0] : '';
}

/** Returns only the fields the file has something for. */
export function parseMetadata(bytes, knownSeries = []) {
  const camera = exif(bytes);
  const old = iptc(camera.iptc ?? photoshopIptc(bytes));
  const xml = xmpPackets(bytes);
  const xmp = (name) => property(xml, name)[0] ?? '';
  const first = (tag) => old.get(tag)?.[0] ?? '';

  const taken_date =
    day(ascii(camera.photo.get(0x9003))) ||
    day(xmp('exif:DateTimeOriginal')) ||
    day(xmp('photoshop:DateCreated')) ||
    day(first(55));

  const windowsTitle = camera.root.get(0x9c9b);
  const title =
    xmp('dc:title') || first(5) || (windowsTitle ? new TextDecoder('utf-16le').decode(windowsTitle.data).split('\0')[0].trim() : '');

  const keywords = [...new Set([...property(xml, 'dc:subject'), ...(old.get(25) ?? [])])].filter(Boolean);
  const series = seriesOf(keywords, property(xml, 'lr:hierarchicalSubject'), knownSeries);

  const place = [
    xmp('Iptc4xmpCore:Location') || first(92),
    xmp('photoshop:City') || first(90),
    xmp('photoshop:Country') || first(101),
  ].filter(Boolean);
  let location = place.join(', ');
  if (!location) {
    const latitude = degrees(camera.gps.get(2), ascii(camera.gps.get(1)));
    const longitude = degrees(camera.gps.get(4), ascii(camera.gps.get(3)));
    // Exactly 0, 0 is what a camera without a position writes.
    if (latitude !== null && longitude !== null && (latitude || longitude)) {
      location = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
    }
  }

  return Object.fromEntries(Object.entries({ title, series, taken_date, location }).filter(([, value]) => value));
}

/** A file that cannot be understood is still added, only with nothing filled in. */
export async function readMetadata(file, knownSeries) {
  try {
    return parseMetadata(new Uint8Array(await file.arrayBuffer()), knownSeries);
  } catch {
    return {};
  }
}
