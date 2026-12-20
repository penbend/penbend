type Props = { title?: string; enabled?: boolean; date?: string };

export function Notice({ title = 'Upcoming events', enabled = true, date = 'March 14, Amsterdam' }: Props) {
    return (
        <article>
            <strong>{title}</strong>
            {enabled && <p>{date}</p>}
        </article>
    );
}
