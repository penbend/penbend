import { type EntrySource, type Site, targets } from '../../frameworks/shared/nested.ts';

function opening(source: string, site: Site): string {
    return JSON.stringify([
        site.name,
        site.componentPath,
        site.importName,
        site.part,
        site.element?.depth,
        source.slice(site.start, site.insert),
    ]);
}

// A child can move between two otherwise identical containers. Without a
// distinct opening tag for each parent we cannot tell which one owns it.
function parents(source: string, sites: Site[]): Map<number, Site> {
    const result = new Map<number, Site>();
    const siblings = new Map<string, number>();

    for (const site of sites) {
        if (! site.tree || site.repeated) {
            continue;
        }

        const key = site.tree.parent + ':' + opening(source, site);
        const previous = siblings.get(key);

        if (previous !== undefined) {
            result.delete(previous);
            continue;
        }

        siblings.set(key, site.start);
        result.set(site.start, site);
    }

    return result;
}

function fingerprint(source: string, site: Site, owners: Map<number, Site>): string | undefined {
    if (! site.tree || site.repeated) {
        return;
    }

    const path: string[] = [];
    let parent = site.tree.parent;

    while (parent !== -1) {
        const owner = owners.get(parent);

        if (! owner?.tree || owner.tree.parent >= parent) {
            return;
        }

        path.push(opening(source, owner));
        parent = owner.tree.parent;
    }

    return JSON.stringify([opening(source, site), source.slice(site.start, site.tree.end), path]);
}

function index(source: string, sites: Site[], unchanged: boolean): Map<string, number | undefined> {
    const owners = parents(source, sites);
    const positions = new Map<string, number | undefined>();

    for (const [position, site] of sites.entries()) {
        // Only byte-identical source can disambiguate duplicates by offset.
        const key = unchanged
            ? site.start + ':' + opening(source, site)
            : fingerprint(source, site, owners);

        if (key !== undefined) {
            positions.set(key, positions.has(key) ? undefined : position);
        }
    }

    return positions;
}

// Focus and review must agree on which original layers survived a save.
export function matchSites(before: EntrySource, after: EntrySource): Map<string, number> {
    const sites = targets(before);
    const unchanged = before.source === after.source;
    const original = index(before.source, sites, unchanged);
    const latest = index(after.source, targets(after), unchanged);
    const matches = new Map<string, number>();

    for (const [key, position] of original) {
        const next = latest.get(key);

        if (position !== undefined && next !== undefined) {
            matches.set(sites[position].id, next);
        }
    }

    return matches;
}

export function match(before: EntrySource, after: EntrySource, id: string): string | undefined {
    const position = matchSites(before, after).get(id);

    return position === undefined ? undefined : targets(after)[position].id;
}
