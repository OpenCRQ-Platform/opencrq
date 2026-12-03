import { describe, expect, it } from 'vitest';
import { DEFAULT_SECTOR_ICON, sectorIcon } from './sector-icon-utils';

describe('sectorIcon', () => {
  it.each([
    ['Agriculture and agribusiness', 'wheat'],
    ['Civil society', 'users'],
    ['Consulting', 'briefcase'],
    ['Culture and entertainment', 'clapperboard'],
    ['Defense', 'shield'],
    ['Diplomacy', 'globe'],
    ['Education', 'graduation-cap'],
    ['Energy', 'zap'],
    ['Finance', 'banknote'],
    ['Government and administrations', 'landmark'],
    ['Health', 'heart-pulse'],
    ['Hospitality', 'hotel'],
    ['Judicial power (justice)', 'scale'],
    ['Logistics', 'truck'],
    ['Manufacturing', 'factory'],
    ['Mining', 'pickaxe'],
    ['Research', 'flask-conical'],
    ['Technologies', 'cpu'],
    ['Telecommunications', 'radio-tower'],
    ['Transport', 'plane'],
    ['Water distribution and supply', 'droplets'],
  ])('gives the OpenCTI sector "%s" its own icon', (name, icon) => {
    expect(sectorIcon(name)).toBe(icon);
  });

  it.each([
    ['Banking', 'banknote'],
    ['Oil and gas', 'zap'],
    ['Pharmaceuticals', 'heart-pulse'],
    ['Aviation', 'plane'],
    ['Media', 'newspaper'],
    ['Think tanks', 'flask-conical'],
    ['International organizations', 'globe'],
  ])('recognizes the sub-sector "%s"', (name, icon) => {
    expect(sectorIcon(name)).toBe(icon);
  });

  it('reads the name without case or accents', () => {
    expect(sectorIcon('ÉNERGIE')).toBe(sectorIcon('energie'));
    expect(sectorIcon('Défense')).toBe('shield');
  });

  it.each(['Non-governmental organizations', 'Non-Governmental Organisations', 'Non governmental organizations'])('gives "%s" the civil society icon, not the government one', (name) => {
    expect(sectorIcon(name)).toBe('users');
  });

  it('tells hospitality apart from health', () => {
    expect(sectorIcon('Hospitals')).toBe('heart-pulse');
    expect(sectorIcon('Hospitality')).toBe('hotel');
  });

  it('only matches a stem at the start of a word', () => {
    expect(sectorIcon('Startups')).toBe(DEFAULT_SECTOR_ICON);
  });

  it.each(['Unknown', 'Something else entirely', ''])('falls back to the default icon for "%s"', (name) => {
    expect(sectorIcon(name)).toBe(DEFAULT_SECTOR_ICON);
  });
});
