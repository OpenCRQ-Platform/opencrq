import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { GapIcon } from '../../../components/ui/gap-icon';
import { ProductMark, productName } from '../../xtm/xtm-counterparts';
import { getConnectorIconBySource, getConnectorNameBySource } from './connectors-list';

interface SourceStackProps {
  /** The reporting connectors' own slugs, or `xtmone`; empty for an asset or finding set by a person. */
  sources: ReadonlyArray<string>,
  className?: string,
}

/**
 * The one provenance mark shared by the assets list, the findings list, both detail banners and
 * the finding's Asset card: connector icons overlap left over right, the leftmost on top, each
 * titled with the connector name, once per connector however many of its sources report it, and a
 * generic one for a source with no icon of its own (an outside source). A person glyph replaces the
 * stack when nothing reports it.
 */
export const SourceStack: FunctionComponent<SourceStackProps> = ({ sources: reported, className }) => {
  const sources = [...new Set(reported)];
  if (sources.length === 0) {
    return (
      <span title={t`Set by user`} className={className}>
        <GapIcon name="user-round" size={16} className="text-default-secondary" aria-label={t`Set by user`} />
      </span>
    );
  }

  return (
    <div className={`flex items-center ${className ?? ''}`}>
      {sources.map((source, index) => {
        const xtmOne = source === 'xtmone';
        const name = xtmOne ? productName('xtmone') : getConnectorNameBySource(source) ?? source;
        const icon = xtmOne ? null : getConnectorIconBySource(source);
        return (
          <span
            key={source}
            title={name}
            className="relative -ml-1.5 flex first:ml-0"
            style={{ zIndex: sources.length - index }}
          >
            {xtmOne && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-elevation-default ring-2 ring-[var(--bg-elevation-default)]">
                <ProductMark product="xtmone" size={12} />
              </span>
            )}
            {!xtmOne && (icon === null
              ? (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-elevation-highlight ring-2 ring-[var(--bg-elevation-default)]">
                  <Icon name="puzzle" size={16} aria-hidden className="size-3" />
                </span>
              )
              : <img src={icon} alt={name} className="h-5 w-5 rounded-full bg-elevation-default object-contain ring-2 ring-[var(--bg-elevation-default)]" />)}
          </span>
        );
      })}
    </div>
  );
};
