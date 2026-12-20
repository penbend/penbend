export function useFormat(locale?: string) {
    return {
        date(value: Date, options: Intl.DateTimeFormatOptions) {
            return new Intl.DateTimeFormat(locale, options).format(value);
        },
    };
}
