interface LocationParts {
  pathname: string,
  searchStr: string,
  hash: string,
}

/**
 * A technique test's unique finding was addressed under `technique` before it was an attack
 * simulation. The address under the new segment keeps the tab, the search and the hash.
 * Null when the address carries no such segment.
 */
export const attackSimulationHref = (location: LocationParts): string | null => {
  const segments = location.pathname.split('/');
  const index = segments.lastIndexOf('findings') + 1;
  if (index === 0 || segments[index] !== 'technique') {
    return null;
  }
  segments[index] = 'attack_simulation';
  return `${segments.join('/')}${location.searchStr}${location.hash === '' ? '' : `#${location.hash}`}`;
};
