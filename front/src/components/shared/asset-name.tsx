import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { AssetNameParts } from '../../utils/asset-name-utils';
import { assetNameDisplay } from '../../utils/asset-name-utils';
import { cn } from '../../utils/cn';

interface AssetNameProps extends AssetNameParts {
  className?: string,
  /** Set where the cell can cut the name (a table row): a real name then carries its full text as a title. */
  titleOnName?: boolean,
}

// Inside a link the colour is the link's, so the name still reads as clickable.
const mutedClassName = 'text-default-secondary in-[a]:text-inherit';

/** The one way to show an asset's name: the muted paint tells a deduced or missing name from a real one. */
export const AssetName: FunctionComponent<AssetNameProps> = ({ name, derivedName, className, titleOnName }) => {
  const display = assetNameDisplay({ name, derivedName });
  if (display.kind === 'name') {
    return <span className={className} title={titleOnName === true ? display.text : undefined}>{display.text}</span>;
  }
  if (display.kind === 'derived') {
    const { text } = display;
    return (
      <span
        className={cn(mutedClassName, 'italic', className)}
        title={i18n._({ id: '{text}, name deduced from the asset\'s properties', message: '{text}, name deduced from the asset\'s properties', values: { text } })}
      >
        {text}
      </span>
    );
  }
  return <span className={cn(mutedClassName, className)}>{t`Unnamed asset`}</span>;
};
