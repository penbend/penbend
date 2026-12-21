import type { Layer } from './model.ts';

// Older documents and MCP clients can still create this sample layer.
export const legacyCardDefaults = {
    text: 'Cinque Terre',
    country: 'Italy',
    radius: 13,
    photo: '6',
};

export interface LegacyCardProps {
    title: string;
    country: string;
    photo: string;
    bookmark: string;
    x: string;
    y: string;
    radius: string;
    width: string;
    height: string;
}

export function legacyCardProps(layer: Layer): LegacyCardProps {
    return {
        title: layer.text,
        country: layer.country ?? legacyCardDefaults.country,
        photo: layer.photo,
        x: '0',
        y: '0',
        width: String(layer.w),
        height: String(layer.h),
        radius: layer.radius + 'px',
        bookmark: 'yes',
    };
}
