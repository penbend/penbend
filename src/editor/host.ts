import type { AgentWork } from '../core/agentWork';
import type { Instance } from '../core/model';
import type { Entry } from '../frameworks/shared/scan';
import type { DropdownItem } from './controls';
import type { Component, InjectionKey, Ref } from 'vue';

// An image to choose: a file in a project, or the name of an image in a design.
export interface Asset {
    path: string;
    url: string;
    project?: string;
    // The address of an image from another website. The path is only a name.
    address?: string;
}

// Each host decides where the images of a person go. The name of an image comes from its contents.
export interface ImageStore {
    add: (file: File) => Promise<string>;
    url: (image: string) => string;
    list: (project?: string) => Promise<Asset[]>;
    // Choose the folder of a project for new images.
    saveIn: (project: string, folder: string) => Promise<void>;
    // Get the data of images from other websites, because a preview has no network.
    download: (addresses: string[]) => Promise<Record<string, string | null>>;
}

// Where the files of a layer come from. A design keeps this with the layer.
export type Origin = NonNullable<Instance['github']>;

export interface RemoteFiles {
    name: string;
    entries: Entry[];
    sources: Map<string, string>;
    skipped: number;
    // What each new layer from these files keeps.
    origin: Origin;
}

// How the host reads a project that is not on this computer. The editor does not know the service,
// its address or the account.
export interface RemoteSource {
    load: (progress: (text: string) => void) => Promise<RemoteFiles>;
    read: (origin: Origin, path: string) => Promise<string>;
    owns: (source: Instance) => boolean;
    // A new layer needs the current revision. An existing layer keeps its own.
    isCurrent: (origin: Origin) => boolean;
}

export interface RemoteProject extends RemoteSource {
    // The texts in the library: its button, its access and what happens to changes.
    label: string;
    access: string;
    note: string;
    // Where a person sends the changed layers. The component gets them as `drafts`.
    review?: { label: string; component: Component };
}

// The places where a host can add its own components. Each component gets the editor session as
// `editor`. For a new place, add its name here and put a HostSlot in the editor.
export type SlotName =
    // On top of the canvas, below the panels.
    | 'canvas'
    // In the rail, after the buttons that open a panel.
    | 'rail';

export interface EditorHost {
    file: {
        id: string;
        name: string;
        project?: { connection: string } | null;
    };
    store: Pick<Storage, 'getItem' | 'setItem'>;
    revision: Ref<number>;
    status: Ref<string>;
    error: Ref<string>;
    conflict?: Ref<boolean>;
    // Without a place for images, the editor does not offer them.
    images?: ImageStore;
    slots?: Partial<Record<SlotName, Component>>;
    remote?: RemoteProject;
    actions?: () => DropdownItem[];
    // The agents that work in the designs of this person.
    agents?: Ref<AgentWork[]>;
    openDesign?: (file: string) => void;
    retry: () => void;
    saveCopy: () => void;
    leave: () => void;
}

export const fileKey: InjectionKey<EditorHost> = Symbol('editorHost');

// A page that only shows a design has no editor, but its layers need the images.
export const imagesKey: InjectionKey<ImageStore> = Symbol('images');

// The same page can also show the agents.
export const agentsKey: InjectionKey<Ref<AgentWork[]>> = Symbol('agents');
