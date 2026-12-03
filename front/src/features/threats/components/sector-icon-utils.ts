import { foldText } from '@app/utils/text-fold';
import type { AnyIconName } from '../../../components/ui/gap-icon';

/** For a sector no rule recognizes: OpenCTI's sector list is open, so any name can arrive. */
export const DEFAULT_SECTOR_ICON: AnyIconName = 'building-2';

// The first rule whose stem starts a word of the folded name wins, so a more specific rule comes
// before a broader one that would also match ("hospitality" before "hospital").
const SECTOR_ICON_RULES: ReadonlyArray<readonly [RegExp, AnyIconName]> = [
  // A non-governmental organization is civil society, not government.
  [/(?<!non[- ])\b(?:government|administration|public sector|municipal|parliament|politic|election)/, 'landmark'],
  [/\b(?:diploma|international|embass|foreign affairs)/, 'globe'],
  [/\b(?:defen[cs]e|military|armed forces|weapon)/, 'shield'],
  [/\b(?:judicia|justice|legal|law)/, 'scale'],
  [/\b(?:financ|bank|insur|payment|crypto|investment|fintech)/, 'banknote'],
  [/\b(?:water)/, 'droplets'],
  [/\b(?:energ|oil|gas\b|electric|nuclear|power|petrol|fuel|utilit)/, 'zap'],
  [/\b(?:hospitality|hotel|touris|travel|restaurant)/, 'hotel'],
  [/\b(?:health|hospital|medic|pharma|biotech)/, 'heart-pulse'],
  [/\b(?:educat|universit|school|academ)/, 'graduation-cap'],
  [/\b(?:research|scien|think tank)/, 'flask-conical'],
  [/\b(?:telecom|communication)/, 'radio-tower'],
  [/\b(?:technolog|software|computer|cyber|digital|internet|semiconductor|electronic)/, 'cpu'],
  [/\b(?:media|press|news|broadcast|journalis|publishing)/, 'newspaper'],
  [/\b(?:cultur|entertainment|sport|gaming|arts\b)/, 'clapperboard'],
  [/\b(?:transport|aviation|aerospace|airline|airport|maritime|shipping|rail|automotive)/, 'plane'],
  [/\b(?:logistic|postal|delivery|supply chain)/, 'truck'],
  [/\b(?:agricultur|agribusiness|food|farm)/, 'wheat'],
  [/\b(?:mining|metal)/, 'pickaxe'],
  [/\b(?:manufactur|industr|chemical|construction|engineering)/, 'factory'],
  [/\b(?:retail|commerce|consumer)/, 'shopping-cart'],
  [/\b(?:consult|professional services)/, 'briefcase'],
  [/\b(?:civil society|non-?profit|ngo|non[- ]?governmental|association|religio)/, 'users'],
];

export const sectorIcon = (sectorName: string): AnyIconName => {
  const folded = foldText(sectorName);
  return SECTOR_ICON_RULES.find(([pattern]) => pattern.test(folded))?.[1] ?? DEFAULT_SECTOR_ICON;
};
