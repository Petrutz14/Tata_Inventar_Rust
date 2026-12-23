import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMetadata, readMetadata } from '../client/src/metadata.js';

const bytes = (...parts) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p) : Buffer.from(p))));

/** A TIFF block: IFD0 pointing to an Exif table (capture date) and a GPS table. */
function tiff({ date, latitude, longitude, little = true }) {
  const out = Buffer.alloc(400);
  const u16 = (v, at) => (little ? out.writeUInt16LE(v, at) : out.writeUInt16BE(v, at));
  const u32 = (v, at) => (little ? out.writeUInt32LE(v, at) : out.writeUInt32BE(v, at));
  out.write(little ? 'II' : 'MM', 0);
  u16(42, 2);
  u32(8, 4);
  const table = (at, entries) => {
    u16(entries.length, at);
    entries.forEach(([tag, type, count, value], i) => {
      const entry = at + 2 + i * 12;
      u16(tag, entry);
      u16(type, entry + 2);
      u32(count, entry + 4);
      if (Buffer.isBuffer(value)) value.copy(out, entry + 8);
      else u32(value, entry + 8);
    });
  };
  table(8, [[0x8769, 4, 1, 50], [0x8825, 4, 1, 100]]);
  table(50, date ? [[0x9003, 2, date.length + 1, 200]] : []);
  if (date) out.write(date, 200);
  const rationals = (values, at) =>
    values.forEach((v, i) => {
      u32(Math.round(v * 100), at + i * 8);
      u32(100, at + i * 8 + 4);
    });
  if (latitude) {
    table(100, [
      [1, 2, 2, Buffer.from(`${latitude[0]}\0`)], [2, 5, 3, 240],
      [3, 2, 2, Buffer.from(`${longitude[0]}\0`)], [4, 5, 3, 270],
    ]);
    rationals(latitude.slice(1), 240);
    rationals(longitude.slice(1), 270);
  }
  return out;
}

const jpeg = (...blocks) => bytes([0xff, 0xd8, 0xff, 0xe1, 0, 0], ...blocks);
const camera = (options) => jpeg('Exif\0\0', tiff(options));

test('capture date from the camera, in either byte order', () => {
  for (const little of [true, false]) {
    const file = camera({ date: '2024:07:09 23:59:59', little });
    assert.deepEqual(parseMetadata(file), { taken_date: '2024-07-09' });
    assert.deepEqual(parseMetadata(tiff({ date: '2024:07:09 23:59:59', little })), { taken_date: '2024-07-09' });
  }
});

test('an unset or impossible date is left empty', () => {
  for (const date of ['0000:00:00 00:00:00', '2024:02:31 10:00:00', '1899:12:31 10:00:00', '    :  :     :  :  ']) {
    assert.deepEqual(parseMetadata(camera({ date })), {}, date);
  }
});

test('GPS position, with south and west negative, and 0,0 ignored', () => {
  const south = camera({ latitude: ['S', 33, 30, 0], longitude: ['W', 70, 15, 36] });
  assert.equal(parseMetadata(south).location, '-33.50000, -70.26000');
  assert.deepEqual(parseMetadata(camera({ latitude: ['N', 0, 0, 0], longitude: ['E', 0, 0, 0] })), {});
});

const xmp = (inside, attributes = '') =>
  jpeg(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:RDF><rdf:Description ${attributes}>${inside}</rdf:Description></rdf:RDF></x:xmpmeta>`);
const list = (name, ...items) => `<${name}><rdf:Bag>${items.map((i) => `<rdf:li>${i}</rdf:li>`).join('')}</rdf:Bag></${name}>`;

test('title, place and date written by an editor, with Romanian letters', () => {
  const file = xmp(
    '<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Pod în ceață &amp; șoaptă</rdf:li></rdf:Alt></dc:title>' +
      '<photoshop:Country>România</photoshop:Country>',
    'photoshop:City="Brașov" photoshop:DateCreated="2023-05-01T08:00:00+03:00"',
  );
  assert.deepEqual(parseMetadata(file), { title: 'Pod în ceață & șoaptă', location: 'Brașov, România', taken_date: '2023-05-01' });
});

test('a series is taken from keywords only when it is clear which one', () => {
  const of = (keywords, known = [], nested = []) =>
    parseMetadata(xmp(list('dc:subject', ...keywords) + list('lr:hierarchicalSubject', ...nested)), known).series;
  assert.equal(of(['Delta']), 'Delta');
  assert.equal(of(['apus', 'munte']), undefined);
  assert.equal(of(['apus', 'delta'], ['Delta']), 'Delta');
  assert.equal(of(['apus', 'delta', 'munte'], ['Delta', 'Munte']), undefined);
  assert.equal(of(['apus', 'munte'], [], ['Serie|Carpați']), 'Carpați');
});

test('older IPTC title and date', () => {
  const record = (set, text) => bytes([0x1c, 2, set, 0, Buffer.byteLength(text)], text);
  const block = bytes(record(5, 'Titlu vechi'), record(55, '20190315'), record(90, 'Sibiu'));
  const file = jpeg('Photoshop 3.0\x008BIM', [4, 4, 0, 0, 0, 0, 0, block.length], block);
  assert.deepEqual(parseMetadata(file), { title: 'Titlu vechi', taken_date: '2019-03-15', location: 'Sibiu' });
});

test('a damaged or empty file gives nothing and never fails', async () => {
  const good = camera({ date: '2024:07:09 10:00:00', latitude: ['N', 45, 0, 0], longitude: ['E', 25, 0, 0] });
  for (let length = 0; length < good.length; length += 7) {
    assert.doesNotThrow(() => parseMetadata(good.subarray(0, length)));
  }
  assert.deepEqual(await readMetadata({ arrayBuffer: async () => { throw new Error('gone'); } }), {});
});
