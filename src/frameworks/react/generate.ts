import { declaration, literal } from './export.ts';
import { reactComponent } from './inspect.ts';

import type { Creation } from '../../core/creation.ts';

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

${declaration(spec.component, defaults)}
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
