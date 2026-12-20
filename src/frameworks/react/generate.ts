import { type Creation, importPath } from '../../core/creation.ts';
import { attributes, componentImport, componentName, declaration, literal } from './export.ts';
import { reactComponent } from './inspect.ts';

export interface ReactInputs {
    exportName: string;
    props: { [k: string]: 'string' | 'number' | 'boolean' };
    required: string[];
    slots: string[];
}

export function reactInputs(source: string, exportName?: string): ReactInputs {
    const component = reactComponent(source, exportName);

    if (! component) {
        throw new Error('Choose a React component with a default or single named export.');
    }

    return {
        exportName: component.name,
        props: Object.fromEntries(component.fields.map((field) => [field.key, field.kind])),
        required: component.fields.filter((field) => field.required).map((field) => field.key),
        slots: component.children ? ['default'] : [],
    };
}

export function reactNote(spec: Creation): string {
    const defaults = new Map([
        ['title', spec.title],
        ['description', spec.description],
    ]);

    return `import * as React from "react";

${declaration(spec.component!, defaults)}
    return (
        <article style={{
            borderRadius: 20,
            background: ${literal(spec.accent)},
            color: "#fff",
            padding: 32,
            overflowWrap: "anywhere",
        }}>
            <h2 style={{ margin: "0 0 16px", font: "400 36px/1.1 Georgia, serif", letterSpacing: "-.04em" }}>
                {text1}
            </h2>
            <p style={{ margin: 0, maxWidth: "46ch", fontSize: 16, lineHeight: 1.5 }}>{text2}</p>
        </article>
    );
}
`;
}

export function reactPage(spec: Creation, exportName?: string): string {
    const path = spec.page!;
    const imports = ['import * as React from "react";'];
    const taken = new Set(['React', componentName(path)]);
    const items: string[] = [];

    for (const dep of [spec.component, spec.include]) {
        if (! dep) {
            continue;
        }

        const existing = dep === spec.include;
        const base = componentName(dep);
        let tag = base;

        for (let index = 2; taken.has(tag); index++) {
            tag = base + index;
        }

        taken.add(tag);
        imports.push(
            componentImport(importPath(path, dep), tag, existing ? exportName : undefined),
        );
        const start = '                <' + tag + (existing ? attributes(spec.values) : '');
        const children = existing ? spec.slots?.default : undefined;
        items.push(
            start + (children === undefined ? ' />' : '>{' + literal(children) + '}</' + tag + '>'),
        );
    }

    if (! items.length) {
        items.push('                <p>{' + literal(spec.description) + '}</p>');
    }

    return `${imports.join('\n')}

${declaration(path, new Map())}
    return (
        <main style={{
            boxSizing: "border-box",
            minHeight: "100vh",
            padding: "clamp(24px, 5vw, 72px)",
            background: "var(--color-shell, #faf9f5)",
            color: "var(--color-ink, #213631)",
            overflowWrap: "anywhere",
        }}>
            <h1 style={{ margin: "0 0 32px", font: "400 clamp(38px, 7vw, 76px)/1.08 Georgia, serif", letterSpacing: "-.055em" }}>
                {${literal(spec.heading)}}
            </h1>
            <section style={{
                display: "grid",
                gap: 20,
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                alignItems: "start",
            }}>
${items.join('\n')}
            </section>
        </main>
    );
}
`;
}
