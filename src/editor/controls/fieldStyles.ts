export const control =
    'w-full min-w-0 rounded-control border border-line bg-surface px-4 text-ink transition-colors outline-none placeholder:text-quiet hover:border-muted/60 focus:border-focus focus:ring-3 focus:ring-focus/15 disabled:opacity-50 aria-invalid:border-critical motion-reduce:transition-none';

export const controlSize = {
    md: 'h-control text-[16px] sm:text-ui',
    lg: 'h-control-lg text-[16px] sm:text-body',
};

export interface FieldProps {
    label: string;
    id?: string;
    hint?: string;
    error?: string;
    size?: keyof typeof controlSize;
    disabled?: boolean;
}
