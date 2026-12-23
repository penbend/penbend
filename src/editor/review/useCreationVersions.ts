import { computed, type ComputedRef, type Ref, ref, shallowRef } from 'vue';

import {
    type CreationOption,
    readOptions,
    saveOption,
    writeOptions,
} from '../../core/creationDrafts';
import { errorMessage } from '../../core/utilities';

import type { Creation } from '../../core/creation';

interface CreationVersions {
    options: Ref<CreationOption[]>;
    selectedOption: Ref<string>;
    option: ComputedRef<CreationOption | undefined>;
    label: Ref<string>;
    sameKind: ComputedRef<CreationOption[]>;
    currentName: ComputedRef<string>;
    save: () => void;
    forget: () => void;
}

export function useCreationVersions(
    optionsKey: string,
    reviewed: Ref<Creation | undefined>,
    failure: Ref<string>,
): CreationVersions {
    const options = shallowRef<CreationOption[]>([]);
    const label = ref('');
    const selectedOption = ref('');
    const option = computed(() =>
        options.value.find((option) => option.name === selectedOption.value),
    );
    const sameKind = computed(() =>
        options.value.filter(
            (option) =>
                option.design.insert?.path === reviewed.value?.insert?.path &&
                !! option.design.page === !! reviewed.value?.page &&
                !! option.design.component === !! reviewed.value?.component,
        ),
    );
    const currentName = computed(
        () =>
            options.value.find(
                (option) => JSON.stringify(option.design) === JSON.stringify(reviewed.value),
            )?.name || 'Current draft',
    );

    try {
        options.value = readOptions(localStorage.getItem(optionsKey));
    } catch {
        /* Browser storage is optional. */
    }

    function persist(next: CreationOption[]): boolean {
        try {
            writeOptions(localStorage, optionsKey, options.value, next);
            options.value = next;
            failure.value = '';

            return true;
        } catch (error) {
            failure.value = 'Could not save versions. ' + errorMessage(error);

            return false;
        }
    }

    function save(): void {
        if (! reviewed.value) {
            return;
        }

        try {
            if (persist(saveOption(options.value, label.value, reviewed.value))) {
                label.value = '';
                selectedOption.value = '';
            }
        } catch (error) {
            failure.value = errorMessage(error);
        }
    }

    function forget(): void {
        if (
            option.value &&
            window.confirm(
                'Delete the saved version “' + option.value.name + '” from this browser?',
            ) &&
            persist(options.value.filter((currentOption) => currentOption !== option.value))
        ) {
            selectedOption.value = '';
        }
    }

    return { options, selectedOption, option, label, sameKind, currentName, save, forget };
}
