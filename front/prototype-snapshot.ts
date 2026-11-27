export type PrototypeSnapshot = Map<object, Map<PropertyKey, PropertyDescriptor>>;

const sameDescriptor = (a: PropertyDescriptor, b: PropertyDescriptor): boolean =>
  a.get === b.get && a.set === b.set && a.value === b.value && a.writable === b.writable
  && a.enumerable === b.enumerable && a.configurable === b.configurable;

export const snapshotPrototypes = (prototypes: Array<object>): PrototypeSnapshot => new Map(prototypes.map((prototype) => [
  prototype,
  new Map(Reflect.ownKeys(prototype).flatMap((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
    return descriptor === undefined ? [] : [[key, descriptor] as const];
  })),
]));

/** Puts every snapshotted object back to its own properties at snapshot time: added keys are deleted, changed and deleted ones redefined. */
export const restorePrototypes = (snapshot: PrototypeSnapshot): void => {
  for (const [prototype, original] of snapshot) {
    for (const key of new Set([...Reflect.ownKeys(prototype), ...original.keys()])) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      const initial = original.get(key);
      if (initial === undefined) {
        Reflect.deleteProperty(prototype, key);
      } else if (descriptor === undefined || !sameDescriptor(descriptor, initial)) {
        Object.defineProperty(prototype, key, initial);
      }
    }
  }
};
