import { type FileName, files, type Snapshot, type Values } from '../../engine/types.ts';

export interface Draft {
    base: Snapshot
    past: Values[]
    edits: Values
    future: Values[]
    conflicts: FileName[]
}

export function createDraft(base: Snapshot): Draft {
    return { base, edits: {}, past: [], future: [], conflicts: [] };
}

export function changes(d: Draft): Values {
    return d.edits;
}

export function batch(d: Draft, updates: Values) {
    const next = { ...d.edits };
    for (const [key, value] of Object.entries(updates)) {
        if (value === d.base.fields[key]?.value) delete next[key];
        else next[key] = value;
    }
    if (JSON.stringify(next) === JSON.stringify(d.edits)) return;
    d.past = [...d.past.slice(- 49), d.edits];
    d.edits = next;
    d.future = [];
}

export function edit(d: Draft, key: string, value: string) {
    batch(d, { [key]: value });
}

export function travel(d: Draft, step: 1 | - 1) {
    const [from, to] = step === 1 ? [d.future, d.past] : [d.past, d.future];
    const last = from.pop();
    if (! last) return;
    to.push(d.edits);
    d.edits = last;
}

export function values(d: Draft) {
    return {
        ...Object.fromEntries(Object.entries(d.base.fields).map(([k, f]) => [k, f.value])),
        ...d.edits,
    };
}

// Retain the old snapshot of a conflicting file until its draft is explicitly discarded.
export function reconcile(d: Draft, next: Snapshot, applied: string[] = []) {
    const conflicts: FileName[] = [];
    const base = { versions: { ...next.versions }, fields: { ...next.fields } };
    for (const key of applied) delete d.edits[key];
    let reset = applied.length > 0;
    for (const file of files) {
        if (d.base.versions[file] === next.versions[file]) continue;
        reset = true;
        const dirty = Object.keys(d.edits).some((k) => d.base.fields[k]?.file === file);
        if (! dirty || applied.some((k) => d.base.fields[k]?.file === file)) continue;
        conflicts.push(file);
        base.versions[file] = d.base.versions[file];
        for (const [k, f] of Object.entries(base.fields)) if (f.file === file) delete base.fields[k];
        for (const [k, f] of Object.entries(d.base.fields)) if (f.file === file) base.fields[k] = f;
    }
    d.conflicts = conflicts;
    d.base = base;
    if (reset) {
        d.past = [];
        d.future = [];
    }
}
