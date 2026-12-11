type NoRestrictedSyntaxEntry = { selector: string, message: string };

const MESSAGE = 'Call `reloadPage()` from lib: a direct reload aborts in-flight requests, and their failures would be reported and logged as errors.';

// `location`, or the same object reached through a global: a router's own `location` is another thing.
const LOCATION = (path: string) => `:matches([${path}.type="Identifier"][${path}.name="location"], [${path}.property.name="location"][${path}.object.name=/^(window|document|globalThis|self)$/])`;

/**
 * Spread into a workspace's `no-restricted-syntax` array (never into a rules object) to send every
 * page reload through `reloadPage()`, which pauses the client error reports while the page unloads.
 */
export const pageReloadSelectors: Array<NoRestrictedSyntaxEntry> = [
  {
    selector: `MemberExpression:matches([property.name="reload"], [property.value="reload"])${LOCATION('object')}`,
    message: MESSAGE,
  },
  {
    selector: `VariableDeclarator${LOCATION('init')} > ObjectPattern > Property[key.name="reload"]`,
    message: MESSAGE,
  },
];
