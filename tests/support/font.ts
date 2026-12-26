// A small font for tests. Each letter is an empty glyph with the same width.
const letters = { first: 0x20, last: 0x7e };
const glyphs = letters.last - letters.first + 2;

type Kind = 'Int16' | 'UInt16' | 'UInt32';

function table(...parts: [Kind, ...number[]][]): Buffer {
    return Buffer.concat(
        parts.flatMap(([kind, ...values]) =>
            values.map((value) => {
                const field = Buffer.alloc(kind === 'UInt32' ? 4 : 2);
                field[`write${kind}BE`](value);

                return field;
            }),
        ),
    );
}

function checksum(data: Buffer): number {
    let sum = 0;

    for (let start = 0; start < data.length; start += 4) {
        sum = (sum + data.readUInt32BE(start)) >>> 0;
    }

    return sum;
}

export function testFont(): Buffer {
    const box = table(['Int16', 1, 0, 0, 500, 700], ['UInt16', 3, 0]);
    const points = Buffer.from([1, 1, 1, 1]);
    const corners = table(['Int16', 0, 500, 0, -500, 0, 0, 700, 0]);
    const outline = Buffer.concat([box, points, corners]);
    const name = Buffer.from('Test', 'utf16le').swap16();
    const tables: Record<string, Buffer> = {
        'OS/2': Buffer.concat([
            table(['UInt16', 4, 600, 400, 5, 0], ['Int16', ...Array<number>(11).fill(100)]),
            Buffer.alloc(10),
            table(
                ['UInt32', 1, 0, 0, 0, 0x54455354],
                ['UInt16', 64, letters.first, letters.last],
                ['Int16', 800, -200, 0],
                ['UInt16', 800, 200],
                ['UInt32', 1, 0],
                ['Int16', 500, 700],
                ['UInt16', 0, letters.first, 1],
            ),
        ]),
        cmap: table(
            ['UInt16', 0, 1, 3, 1],
            ['UInt32', 12],
            ['UInt16', 4, 32, 0, 4, 4, 1, 0, letters.last, 0xffff, 0, letters.first, 0xffff],
            ['Int16', 1 - letters.first, 1],
            ['UInt16', 0, 0],
        ),
        glyf: outline,
        head: table(
            ['UInt32', 0x10000, 0x10000, 0, 0x5f0f3cf5],
            ['UInt16', 0, 1000],
            ['UInt32', 0, 0, 0, 0],
            ['Int16', 0, 0, 500, 700],
            ['UInt16', 0, 8],
            ['Int16', 2, 1, 0],
        ),
        hhea: table(
            ['UInt32', 0x10000],
            ['Int16', 800, -200, 0],
            ['UInt16', 600],
            ['Int16', 0, 0, 500, 1, 0, 0, 0, 0, 0, 0, 0],
            ['UInt16', glyphs],
        ),
        hmtx: table(['Int16', ...Array(glyphs).fill([600, 0]).flat()]),
        loca: table(['UInt32', 0, ...Array<number>(glyphs).fill(outline.length)]),
        maxp: table(
            ['UInt32', 0x10000],
            ['UInt16', glyphs, 4, 1, ...[0, 0, 1], ...Array<number>(8).fill(0)],
        ),
        name: Buffer.concat([table(['UInt16', 0, 1, 18, 3, 1, 0x409, 1, name.length, 0]), name]),
        post: table(['UInt32', 0x30000, 0], ['Int16', -100, 50], ['UInt32', 0, 0, 0, 0, 0]),
    };
    const entries = Object.entries(tables);
    let offset = 12 + entries.length * 16;
    const records: Buffer[] = [table(['UInt32', 0x10000], ['UInt16', entries.length, 128, 3, 32])];
    const bodies: Buffer[] = [];

    for (const [tag, data] of entries) {
        const body = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
        const place = table(['UInt32', checksum(body), offset, data.length]);
        records.push(Buffer.from(tag), place);
        bodies.push(body);
        offset += body.length;
    }

    return Buffer.concat([...records, ...bodies]);
}
