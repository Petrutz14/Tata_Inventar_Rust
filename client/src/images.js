const MAX_SIDE = 400;

// Formats a camera or photo editor writes. Browsers can show only some of them.
const EXTENSIONS = (
  'jpg jpeg jpe png webp gif bmp avif tif tiff heic heif jxl psd psb ' +
  'raw dng cr2 cr3 crw nef nrw arw srf sr2 raf orf rw2 rwl pef srw x3f 3fr fff iiq erf mef mos mrw dcr kdc gpr'
).split(' ');

/** For the file picker. Some computers give RAW files no type, so the endings are listed too. */
export const ACCEPT = ['image/*', ...EXTENSIONS.map((e) => `.${e}`)].join(',');

export const isPhoto = (file) =>
  file.type.startsWith('image/') || EXTENSIONS.includes(file.name.split('.').pop().toLowerCase());

/** Size of the JPEG starting at `start`, or 0 if it is not one a browser can show. */
function jpegArea(bytes, start) {
  let at = start + 2;
  let exif = false;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { area: ((bytes[at + 5] << 8) | bytes[at + 6]) * ((bytes[at + 7] << 8) | bytes[at + 8]), exif };
    }
    // Lossless JPEG (the sensor data in some RAW files) or the image data itself.
    if ([0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xda].includes(marker)) break;
    if (marker === 0xe1 && bytes[at + 4] === 0x45 && bytes[at + 5] === 0x78) exif = true;
    at += 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
  }
  return { area: 0, exif };
}

/** How the camera was held, as written in a RAW file (1 = upright). */
function orientation(bytes) {
  let base = 0;
  if (String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp') {
    // Canon CR3 keeps the same table inside a box named CMT1.
    const head = bytes.subarray(0, 200000);
    const box = head.findIndex((b, i) => b === 0x43 && head[i + 1] === 0x4d && head[i + 2] === 0x54 && head[i + 3] === 0x31);
    if (box < 0) return 1;
    base = box + 4;
  }
  const little = bytes[base] === 0x49 && bytes[base + 1] === 0x49;
  if (!little && !(bytes[base] === 0x4d && bytes[base + 1] === 0x4d)) return 1;
  const view = new DataView(bytes.buffer, base);
  try {
    const table = view.getUint32(4, little);
    const count = view.getUint16(table, little);
    for (let i = 0; i < count; i++) {
      const entry = table + 2 + i * 12;
      if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
    }
  } catch {
    // A table pointing outside the file: treat the picture as upright.
  }
  return 1;
}

/** RAW, PSD and many TIFF files carry a ready-made JPEG preview. Finds the largest one. */
async function preview(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const found = [];
  for (let at = bytes.indexOf(0xff); at !== -1; at = bytes.indexOf(0xff, at + 1)) {
    if (bytes[at + 1] !== 0xd8 || bytes[at + 2] !== 0xff) continue;
    const { area, exif } = jpegArea(bytes, at);
    if (area) found.push({ at, area, exif });
  }
  found.sort((a, b) => b.area - a.area);
  for (const { at, exif } of found) {
    try {
      const image = await createImageBitmap(file.slice(at, file.size, 'image/jpeg'));
      // A preview with its own camera data is already turned the right way by the browser.
      return { image, turn: exif ? 1 : orientation(bytes) };
    } catch {
      // Damaged or cut short: try the next one.
    }
  }
  throw new Error('invalid_image');
}

/** Shrinks a picture in the browser to a small JPEG, returned as base64. */
export async function shrink(file) {
  let image;
  let turn = 1;
  try {
    image = await createImageBitmap(file);
  } catch {
    ({ image, turn } = await preview(file));
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const sideways = turn === 6 || turn === 8;
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // transparent areas would otherwise turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate({ 3: Math.PI, 6: Math.PI / 2, 8: -Math.PI / 2 }[turn] ?? 0);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
}
