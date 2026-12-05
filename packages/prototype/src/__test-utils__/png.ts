import { inflateSync } from 'node:zlib';

/** The size of a PNG, from its header: width and height in pixels. */
export function pngSize(png: Buffer): { width: number; height: number } {
    if (png.subarray(1, 4).toString('latin1') !== 'PNG' || png.subarray(12, 16).toString('latin1') !== 'IHDR') throw new Error('No PNG.');
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** How many pixels of a PNG are not white: the ones something was drawn on. */
export function nonWhitePixels(png: Buffer): number {
    const { width, height, channels, pixels } = decodePng(png);
    let count = 0;

    for (let at = 0; at < width * height * channels; at += channels) {
        if (pixels[at] !== 255 || pixels[at + 1] !== 255 || pixels[at + 2] !== 255) count++;
    }
    return count;
}

/**
 * The pixels of a PNG as a screenshot of Chromium has them: 8 bits per channel, RGB or RGBA, not interlaced. Each row
 * comes with a filter, which is undone here.
 */
function decodePng(png: Buffer): { width: number; height: number; channels: number; pixels: Buffer } {
    const { width, height } = pngSize(png);
    const depth = png[24];
    const colorType = png[25];
    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;

    if (depth !== 8 || channels === 0 || png[28] !== 0) {
        throw new Error(`A PNG of bit depth ${depth}, color type ${colorType} and interlace ${png[28]} is not supported here.`);
    }

    const data: Buffer[] = [];

    for (let at = 8; at < png.length;) {
        const length = png.readUInt32BE(at);
        const type = png.subarray(at + 4, at + 8).toString('latin1');

        if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
        at += 12 + length;
    }

    const filtered = inflateSync(Buffer.concat(data));
    const stride = width * channels;
    const pixels = Buffer.alloc(stride * height);

    for (let row = 0; row < height; row++) {
        const filter = filtered[row * (stride + 1)];
        const line = filtered.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1));

        for (let x = 0; x < stride; x++) {
            const left = x >= channels ? pixels[row * stride + x - channels] : 0;
            const up = row > 0 ? pixels[(row - 1) * stride + x] : 0;
            const upLeft = row > 0 && x >= channels ? pixels[(row - 1) * stride + x - channels] : 0;
            const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];

            pixels[row * stride + x] = (line[x] + predictor) & 0xff;
        }
    }
    return { width, height, channels, pixels };
}

function paeth(left: number, up: number, upLeft: number): number {
    const estimate = left + up - upLeft;
    const toLeft = Math.abs(estimate - left);
    const toUp = Math.abs(estimate - up);
    const toUpLeft = Math.abs(estimate - upLeft);

    return toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
}
