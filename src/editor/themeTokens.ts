export interface ThemeRow {
    name: string;
    value: string;
    color: boolean;
    changed?: boolean;
}

export function tokenGroup(row: ThemeRow): string {
    if (row.color) {
        return 'colors';
    }

    const name = row.name.replace(/^--/, '');

    if (/^(border-)?radius/.test(name)) {
        return 'radius';
    }

    if (/^(box-)?shadow/.test(name)) {
        return 'tokenShadows';
    }

    if (/^(space|spacing|padding|gap)/.test(name)) {
        return 'spacing';
    }

    if (/^leading|line-height/.test(name)) {
        return 'tokenLeading';
    }

    if (/^tracking|letter-spacing/.test(name)) {
        return 'tokenTracking';
    }

    if (name.includes('font-weight')) {
        return 'fontWeight';
    }

    if (/^font(?!-size)/.test(name)) {
        return 'tokenFamily';
    }

    return 'tokenSize';
}
