/**
 * A layer is a catalogue row with a parent control: it keeps its own edges, level, coverage and
 * measurement, its control's page lists it, and every list of controls leaves it out.
 */
export const isLayer = (control: { readonly parentId?: string | null }): boolean => control.parentId != null;

/** A control's name where it stands without its parent's page around it: "TLS · Post-quantum key exchange" for a layer. */
export const controlLabel = (control: { readonly name: string, readonly parentExternalId: string | null }): string =>
  (control.parentExternalId === null ? control.name : `${control.parentExternalId} · ${control.name}`);
