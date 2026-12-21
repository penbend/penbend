export function useFormat(locale?: string): {
    date(value: Date, options: Intl.DateTimeFormatOptions): string;
} {
    return {
        date(value: Date, options: Intl.DateTimeFormatOptions): string {
            return new Intl.DateTimeFormat(locale, options).format(value);
        },
    };
}
