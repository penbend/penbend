import type { ReactNode } from 'react';

type Props = { children?: ReactNode; disabled?: boolean };

export default function Button({ children, disabled = false }: Props) {
    return <button type="button" disabled={disabled}>{children}</button>;
}
