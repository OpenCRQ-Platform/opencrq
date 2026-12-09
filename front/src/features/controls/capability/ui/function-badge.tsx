import { Chip } from '@filigran/design-system';
import type { CapabilityFunction, ControlLinkEffect } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';

// Susceptibility function an edge acts on. `prevent` is scored by the engine; `detect` is
// catalogue data shown in the UI but not yet scored. Functions are categorical (not ordinal),
// so they render as plain neutral chips.
export const functionLabel = (value: CapabilityFunction): string => {
  switch (value) {
    case 'prevent': return t`Prevent`;
    case 'detect': return t`Detect`;
    default: return value;
  }
};

/** What a link does against its technique, written to follow its function's label. */
export const effectLabel = (effect: ControlLinkEffect): string => {
  switch (effect) {
    case 'removes_flaw': return t({ message: 'removes the flaw', context: 'link effect' });
    case 'identifies_flaw': return t({ message: 'finds the flaw', context: 'link effect' });
    case 'blocks_access': return t({ message: 'blocks access', context: 'link effect' });
    case 'resists': return t({ message: 'resists the attack', context: 'link effect' });
    case 'collects': return t({ message: 'collects the traces', context: 'link effect' });
    case 'watches': return t({ message: 'watches the traces', context: 'link effect' });
    case 'recognizes': return t({ message: 'recognizes the attack', context: 'link effect' });
    case 'contains': return t({ message: 'contains the spread', context: 'link effect' });
    case 'evicts': return t({ message: 'evicts the attacker', context: 'link effect' });
    case 'renders_unusable': return t({ message: 'renders the data unusable', context: 'link effect' });
    case 'recovers': return t({ message: 'restores after the damage', context: 'link effect' });
    default: return effect;
  }
};

export const effectDescription = (effect: ControlLinkEffect): string => {
  switch (effect) {
    case 'removes_flaw': return t`Removes the flaw the technique exploits, as patching or secure development does.`;
    case 'identifies_flaw': return t`Finds the flaw or misconfiguration the technique would exploit, as posture management does.`;
    case 'blocks_access': return t`Closes the network path to the target before the technique can reach it.`;
    case 'resists': return t`Blocks or slows the attack itself.`;
    case 'collects': return t`Produces the traces of the technique, which someone else has to exploit.`;
    case 'watches': return t`Has people look at the traces of the technique.`;
    case 'recognizes': return t`Identifies the attack by itself and raises it.`;
    case 'contains': return t`Blocks the spread once the attacker is inside.`;
    case 'evicts': return t`Removes the attacker once seen: kills a process, isolates a host, revokes a session.`;
    case 'renders_unusable': return t`Lets the attack take the data, but leaves it unreadable for as long as the encryption holds.`;
    case 'recovers': return t`Restores what the attack damaged.`;
    default: return effect;
  }
};

const capitalized = (label: string): string => `${label.charAt(0).toLocaleUpperCase()}${label.slice(1)}`;

interface FunctionBadgeProps {
  value: CapabilityFunction,
  /** The effects of the link reading that function, one chip each after the function. */
  effects?: ReadonlyArray<ControlLinkEffect>,
}

export const FunctionBadge: FunctionComponent<FunctionBadgeProps> = ({ value, effects }) => {
  if (effects === undefined || effects.length === 0) {
    return <Chip label={functionLabel(value)} />;
  }
  return (
    <span className="flex flex-wrap gap-1.5 py-1.5 whitespace-normal">
      {effects.map((effect) => (
        <span key={effect} title={effectDescription(effect)}>
          <Chip label={`${functionLabel(value)} · ${effectLabel(effect)}`} />
        </span>
      ))}
    </span>
  );
};

/** A link no function reads, which shows its effect alone. */
export const EffectBadge: FunctionComponent<{ effect: ControlLinkEffect }> = ({ effect }) => (
  <span title={effectDescription(effect)}>
    <Chip label={capitalized(effectLabel(effect))} />
  </span>
);
