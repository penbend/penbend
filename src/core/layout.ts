// The same finite choices drive inline CSS validation, Tailwind candidates and the inspector.
type Option = [css: string, utility: string, label: string]
type LayoutProperty =
    | 'display'
    | 'flex-direction'
    | 'flex-wrap'
    | 'justify-content'
    | 'align-items'
    | 'grid-template-columns'
export type LayoutField = { key: string; property: LayoutProperty; label: string; options: Option[] }
export const layoutFields: LayoutField[] = [
    {
        key: 'display',
        property: 'display',
        label: 'Display',
        options: [
            ['block', 'block', 'Block'],
            ['flex', 'flex', 'Flex'],
            ['grid', 'grid', 'Grid'],
            ['inline-flex', 'inline-flex', 'Inline flex'],
            ['inline-grid', 'inline-grid', 'Inline grid'],
        ],
    },
    {
        key: 'direction',
        property: 'flex-direction',
        label: 'Direction',
        options: [
            ['row', 'flex-row', 'Row'],
            ['column', 'flex-col', 'Column'],
            ['row-reverse', 'flex-row-reverse', 'Reverse row'],
            ['column-reverse', 'flex-col-reverse', 'Reverse column'],
        ],
    },
    {
        key: 'wrap',
        property: 'flex-wrap',
        label: 'Wrap',
        options: [
            ['nowrap', 'flex-nowrap', 'No wrap'],
            ['wrap', 'flex-wrap', 'Wrap'],
            ['wrap-reverse', 'flex-wrap-reverse', 'Reverse'],
        ],
    },
    {
        key: 'columns',
        property: 'grid-template-columns',
        label: 'Columns',
        options: Array.from(
            { length: 12 },
            (_, i) =>
                [
                    'repeat(' + (i + 1) + ', minmax(0, 1fr))',
                    'grid-cols-' + (i + 1),
                    String(i + 1),
                ] as Option,
        ),
    },
    {
        key: 'items',
        property: 'align-items',
        label: 'Align items',
        options: [
            ['flex-start', 'items-start', 'Start'],
            ['center', 'items-center', 'Center'],
            ['flex-end', 'items-end', 'End'],
            ['stretch', 'items-stretch', 'Stretch'],
            ['baseline', 'items-baseline', 'Baseline'],
        ],
    },
    {
        key: 'justify',
        property: 'justify-content',
        label: 'Justify',
        options: [
            ['flex-start', 'justify-start', 'Start'],
            ['center', 'justify-center', 'Center'],
            ['flex-end', 'justify-end', 'End'],
            ['space-between', 'justify-between', 'Space between'],
            ['space-around', 'justify-around', 'Space around'],
            ['space-evenly', 'justify-evenly', 'Space evenly'],
        ],
    },
];

// Flex direction changes which property controls each physical axis.
export function alignmentAt(point: number, direction: string, wrap: string, rtl = false) {
    const column = direction.startsWith('column');
    const x = point % 3,
        y = Math.floor(point / 3);
    const reverseMain = direction.endsWith('reverse') !== (! column && rtl);
    const reverseCross = (wrap === 'wrap-reverse') !== (column && rtl);
    const main = column ? y : x,
        cross = column ? x : y;
    return { justify: reverseMain ? 2 - main : main, items: reverseCross ? 2 - cross : cross };
}

export function alignmentPoints(direction: string, wrap = 'nowrap', rtl = false) {
    const stops = ['flex-start', 'center', 'flex-end'] as const;
    return Array.from({ length: 9 }, (_, i) => {
        const axes = alignmentAt(i, direction, wrap, rtl);
        return { items: stops[axes.items], justify: stops[axes.justify] };
    });
}
