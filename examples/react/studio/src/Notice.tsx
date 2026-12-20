type Props = { title?: string; enabled?: boolean };

export function Notice({ title = 'Upcoming events', enabled = true }: Props) {
    return (
        <article>
            <strong>{title}</strong>
            {enabled && <p>March 14, Amsterdam</p>}
        </article>
    );
}
