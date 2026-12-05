import { brotliCompressSync } from 'node:zlib';

/** The formats {@link testFont} writes, by the extension of their file. */
export type TestFontFormat = 'ttf' | 'woff' | 'woff2';

/** The media type of each format, as a server sends it. */
export const TEST_FONT_TYPES: Record<TestFontFormat, string> = { ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2' };

/**
 * A font that Chromium loads, of a few hundred bytes: one glyph (a box, `.notdef`) and no character, named `family`.
 * Text in it shows in the fallback font, but the browser fetches it, takes it and counts it as loaded
 * (`document.fonts`), as a real font. The same tables as TrueType, WOFF (not compressed) or WOFF2 (Brotli, glyf and
 * loca not transformed).
 */
export function testFont(family: string, format: TestFontFormat): Buffer {
    const tables = fontTables(family);

    return format === 'ttf' ? sfnt(tables) : format === 'woff' ? woff(tables) : woff2(tables);
}

type Tables = Record<string, Buffer>;

/** A table of `size` bytes, written by `fill`. */
function table(size: number, fill: (bytes: Buffer) => void): Buffer {
    const bytes = Buffer.alloc(size);

    fill(bytes);
    return bytes;
}

/** The tables every TrueType font has, by tag, sorted: 1000 units per em, the one glyph 400 × 700. */
function fontTables(family: string): Tables {
    const names: [number, string][] = [
        [1, family],
        [2, 'Regular'],
        [4, `${family} Regular`],
        [6, `${family.replace(/\W/g, '')}-Regular`]
    ];
    const strings = names.map(([id, text]): [number, Buffer] => [id, Buffer.from(text, 'utf16le').swap16()]);
    const stringsAt = 6 + 12 * strings.length;

    return {
        'OS/2': table(96, (bytes) => {
            bytes.writeUInt16BE(4, 0);
            bytes.writeInt16BE(500, 2);
            bytes.writeUInt16BE(400, 4);
            bytes.writeUInt16BE(5, 6);
            bytes.write('NGPR', 58, 'latin1');
            bytes.writeUInt16BE(0x40, 62);
            bytes.writeUInt16BE(0x20, 64);
            bytes.writeUInt16BE(0x20, 66);
            bytes.writeInt16BE(800, 68);
            bytes.writeInt16BE(-200, 70);
            bytes.writeUInt16BE(800, 74);
            bytes.writeUInt16BE(200, 76);
            bytes.writeUInt32BE(1, 78);
        }),
        // Windows Unicode, format 4 with the closing segment only: no character has a glyph.
        cmap: table(36, (bytes) => {
            bytes.writeUInt16BE(1, 2);
            bytes.writeUInt16BE(3, 4);
            bytes.writeUInt16BE(1, 6);
            bytes.writeUInt32BE(12, 8);
            bytes.writeUInt16BE(4, 12);
            bytes.writeUInt16BE(24, 14);
            bytes.writeUInt16BE(2, 18);
            bytes.writeUInt16BE(2, 20);
            bytes.writeUInt16BE(0xffff, 26);
            bytes.writeUInt16BE(0xffff, 30);
            bytes.writeInt16BE(1, 32);
        }),
        glyf: table(36, (bytes) => {
            bytes.writeInt16BE(1, 0);
            bytes.writeInt16BE(400, 6);
            bytes.writeInt16BE(700, 8);
            bytes.writeUInt16BE(3, 10);
            bytes.fill(1, 14, 18);
            [0, 400, 0, -400].forEach((x, index) => bytes.writeInt16BE(x, 18 + 2 * index));
            [0, 0, 700, 0].forEach((y, index) => bytes.writeInt16BE(y, 26 + 2 * index));
        }),
        head: table(54, (bytes) => {
            bytes.writeUInt32BE(0x00010000, 0);
            bytes.writeUInt32BE(0x00010000, 4);
            bytes.writeUInt32BE(0x5f0f3cf5, 12);
            bytes.writeUInt16BE(0x000b, 16);
            bytes.writeUInt16BE(1000, 18);
            bytes.writeInt16BE(400, 40);
            bytes.writeInt16BE(700, 42);
            bytes.writeUInt16BE(8, 46);
            bytes.writeInt16BE(2, 48);
        }),
        hhea: table(36, (bytes) => {
            bytes.writeUInt32BE(0x00010000, 0);
            bytes.writeInt16BE(800, 4);
            bytes.writeInt16BE(-200, 6);
            bytes.writeUInt16BE(500, 10);
            bytes.writeInt16BE(100, 14);
            bytes.writeInt16BE(400, 16);
            bytes.writeInt16BE(1, 18);
            bytes.writeUInt16BE(1, 34);
        }),
        hmtx: table(4, (bytes) => bytes.writeUInt16BE(500, 0)),
        loca: table(4, (bytes) => bytes.writeUInt16BE(17, 2)),
        maxp: table(32, (bytes) => {
            bytes.writeUInt32BE(0x00010000, 0);
            bytes.writeUInt16BE(1, 4);
            bytes.writeUInt16BE(4, 6);
            bytes.writeUInt16BE(1, 8);
            bytes.writeUInt16BE(2, 14);
        }),
        name: table(stringsAt + strings.reduce((sum, [, text]) => sum + text.length, 0), (bytes) => {
            let offset = 0;

            bytes.writeUInt16BE(strings.length, 2);
            bytes.writeUInt16BE(stringsAt, 4);
            strings.forEach(([id, text], index) => {
                const record = 6 + 12 * index;

                bytes.writeUInt16BE(3, record);
                bytes.writeUInt16BE(1, record + 2);
                bytes.writeUInt16BE(0x409, record + 4);
                bytes.writeUInt16BE(id, record + 6);
                bytes.writeUInt16BE(text.length, record + 8);
                bytes.writeUInt16BE(offset, record + 10);
                text.copy(bytes, stringsAt + offset);
                offset += text.length;
            });
        }),
        post: table(32, (bytes) => {
            bytes.writeUInt32BE(0x00030000, 0);
            bytes.writeInt16BE(-100, 8);
            bytes.writeInt16BE(50, 10);
        })
    };
}

const padded = (length: number): number => (length + 3) & ~3;

function checksum(bytes: Buffer): number {
    const words = Buffer.alloc(padded(bytes.length));
    let sum = 0;

    bytes.copy(words);
    for (let at = 0; at < words.length; at += 4) sum = (sum + words.readUInt32BE(at)) >>> 0;
    return sum;
}

/** The size of the TrueType font of `tables`. */
function sfntSize(tables: Tables): number {
    return Object.values(tables).reduce((size, data) => size + padded(data.length), 12 + 16 * Object.keys(tables).length);
}

function sfnt(tables: Tables): Buffer {
    const tags = Object.keys(tables);
    const power = Math.floor(Math.log2(tags.length));
    const font = Buffer.alloc(sfntSize(tables));
    let offset = 12 + 16 * tags.length;

    font.writeUInt32BE(0x00010000, 0);
    font.writeUInt16BE(tags.length, 4);
    font.writeUInt16BE(16 * 2 ** power, 6);
    font.writeUInt16BE(power, 8);
    font.writeUInt16BE(16 * (tags.length - 2 ** power), 10);
    tags.forEach((tag, index) => {
        const record = 12 + 16 * index;

        font.write(tag, record, 'latin1');
        font.writeUInt32BE(checksum(tables[tag]), record + 4);
        font.writeUInt32BE(offset, record + 8);
        font.writeUInt32BE(tables[tag].length, record + 12);
        tables[tag].copy(font, offset);
        offset += padded(tables[tag].length);
    });
    // head's checkSumAdjustment, 0 until now: the sum of the whole font then comes to the magic number.
    font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, font.readUInt32BE(12 + 16 * tags.indexOf('head') + 8) + 8);
    return font;
}

function woff(tables: Tables): Buffer {
    const tags = Object.keys(tables);
    let offset = 44 + 20 * tags.length;
    const font = Buffer.alloc(offset + tags.reduce((size, tag) => size + padded(tables[tag].length), 0));

    font.write('wOFF', 0, 'latin1');
    font.writeUInt32BE(0x00010000, 4);
    font.writeUInt32BE(font.length, 8);
    font.writeUInt16BE(tags.length, 12);
    font.writeUInt32BE(sfntSize(tables), 16);
    font.writeUInt16BE(1, 20);
    tags.forEach((tag, index) => {
        const entry = 44 + 20 * index;

        font.write(tag, entry, 'latin1');
        font.writeUInt32BE(offset, entry + 4);
        // As long as it is: not compressed.
        font.writeUInt32BE(tables[tag].length, entry + 8);
        font.writeUInt32BE(tables[tag].length, entry + 12);
        font.writeUInt32BE(checksum(tables[tag]), entry + 16);
        tables[tag].copy(font, offset);
        offset += padded(tables[tag].length);
    });
    return font;
}

/** The tags WOFF2 knows by their index, the first of its list. */
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep'];

/** A number as WOFF2's UIntBase128: seven bits a byte, the highest first. */
function base128(value: number): Buffer {
    const bytes: number[] = [];

    for (let rest = value; bytes.length === 0 || rest > 0; rest >>>= 7) bytes.unshift((rest & 0x7f) | (bytes.length === 0 ? 0 : 0x80));
    return Buffer.from(bytes);
}

function woff2(tables: Tables): Buffer {
    const tags = Object.keys(tables);
    // Transform 3 is none for glyf and loca, 0 for the other tables.
    const directory = Buffer.concat(
        tags.map((tag) => Buffer.concat([Buffer.from([WOFF2_TAGS.indexOf(tag) | (tag === 'glyf' || tag === 'loca' ? 3 << 6 : 0)]), base128(tables[tag].length)]))
    );
    const compressed = brotliCompressSync(Buffer.concat(tags.map((tag) => tables[tag])));
    const font = Buffer.alloc(padded(48 + directory.length + compressed.length));

    font.write('wOF2', 0, 'latin1');
    font.writeUInt32BE(0x00010000, 4);
    font.writeUInt32BE(font.length, 8);
    font.writeUInt16BE(tags.length, 12);
    font.writeUInt32BE(sfntSize(tables), 16);
    font.writeUInt32BE(compressed.length, 20);
    font.writeUInt16BE(1, 24);
    directory.copy(font, 48);
    compressed.copy(font, 48 + directory.length);
    return font;
}
