// Collapse only the prefix and suffix shared by all three versions. Keep
// insertions and deletions visible without guessing how lines should merge.
export function conflictRegion(
    loaded: string,
    disk: string,
    proposed: string,
): { line: number; loaded: string; disk: string; proposed: string } {
    const versions = [loaded, disk, proposed].map((version) => version.split(/\r?\n/));
    const length = Math.min(...versions.map((lines) => lines.length));
    let start = 0;
    let end = 0;

    while (start < length && versions.every((lines) => lines[start] === versions[0][start])) {
        start++;
    }

    while (
        start + end < length &&
        versions.every((lines) => lines.at(-1 - end) === versions[0].at(-1 - end))
    ) {
        end++;
    }

    const parts = versions.map((lines) => lines.slice(start, lines.length - end).join('\n'));

    return { line: start + 1, loaded: parts[0], disk: parts[1], proposed: parts[2] };
}
