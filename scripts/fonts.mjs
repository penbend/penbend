import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';

// Refresh the bundled catalogue from Google Fonts metadata (see THIRD_PARTY.md).
const { familyMetadataList } = JSON.parse(readFileSync(0, 'utf8'));
const rows = [];

for (const { family, fonts } of familyMetadataList.sort((a, b) => a.popularity - b.popularity)) {
    const styles = Object.keys(fonts);

    if (!/^[a-zA-Z0-9 ]+$/.test(family) || !styles.length || styles.some(style => !/^\d+i?$/.test(style))) {
        throw new Error('Unexpected Google Fonts metadata for ' + family);
    }

    rows.push('    ' + JSON.stringify(family) + ': [' + styles.map(style => JSON.stringify(style)).join(', ') + ']');
}

if (!rows.length) {
    throw new Error('Empty Google Fonts catalogue');
}

writeFileSync(new URL('../src/core/googleFonts.json', import.meta.url), '{\n' + rows.join(',\n') + '\n}\n');
