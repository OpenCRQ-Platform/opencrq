import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { sourceLogo } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { GapIcon } from '../../../components/ui/gap-icon';
import { formatList } from '../../../utils/format-list';
import { ProductMark, productName } from '../../xtm/xtm-counterparts';
import { sourceInitial, XTM_ONE_SOURCE_TYPE } from '../pushed-source-utils';
import { getConnectorIconBySource, getConnectorNameBySource } from './connectors-list';

const PERSON_SOURCE = 'user';

/** XTM One, by the slug the stack is given or by the source type it pushes under. */
const isXtmOne = (source: string): boolean => source === 'xtmone' || source === XTM_ONE_SOURCE_TYPE;

const reportingSourceLogo = (source: string): string | null => getConnectorIconBySource(source) ?? sourceLogo(source);

export const reportingSourceName = (source: string): string =>
  (isXtmOne(source) ? productName('xtmone') : getConnectorNameBySource(source) ?? source);

const SourceInitial: FunctionComponent<{ source: string, size: number }> = ({ source, size }) => (
  <Text
    as="span"
    aria-hidden
    variant={size >= 20 ? 'content-compact-bold' : 'content-caption'}
    className="flex shrink-0 items-center justify-center rounded-full bg-elevation-highlight leading-none text-default-secondary"
    style={{ width: size, height: size }}
  >
    {sourceInitial(reportingSourceName(source))}
  </Text>
);

export const ReportingSourceIcon: FunctionComponent<{ source: string, size: number }> = ({ source, size }) => {
  if (isXtmOne(source)) {
    return <ProductMark product="xtmone" size={size} />;
  }
  const icon = reportingSourceLogo(source);
  return icon === null
    ? <SourceInitial source={source} size={size} />
    : <img src={icon} alt="" className="rounded-full object-contain" style={{ width: size, height: size }} />;
};

/** A source's mark followed by its name, for a cell that names one source. */
export const ReportingSourceLabel: FunctionComponent<{ source: string }> = ({ source }) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <ReportingSourceIcon source={source} size={16} />
    <span className="truncate">{reportingSourceName(source)}</span>
  </span>
);

interface SourceStackProps {
  /** Connector slugs, `xtmone`, pushing source types and the scanners behind them, empty for an asset or finding set by a person. */
  sources: ReadonlyArray<string>,
  className?: string,
}

/** Past this many marks, the others are counted in a `+N` that names them on hover. */
const MARKS_SHOWN = 3;

const PersonMark: FunctionComponent = () => (
  <span role="img" aria-label={t`Set by user`} title={t`Set by user`} className="flex">
    <GapIcon name="user-round" size={20} className="text-default-secondary" />
  </span>
);

const SourceMark: FunctionComponent<{ source: string }> = ({ source }) => {
  if (source === PERSON_SOURCE) {
    return <PersonMark />;
  }
  const name = reportingSourceName(source);
  const connectorIcon = getConnectorIconBySource(source);
  const icon = connectorIcon ?? sourceLogo(source);
  return (
    <span role="img" aria-label={name} title={name} className="flex">
      {isXtmOne(source) && <ProductMark product="xtmone" size={20} />}
      {!isXtmOne(source) && icon === null && <SourceInitial source={source} size={20} />}
      {!isXtmOne(source) && icon !== null && (
        <img src={icon} alt="" className={`h-5 w-5 object-contain ${connectorIcon === null ? '' : 'rounded-full'}`} />
      )}
    </span>
  );
};

/**
 * The one provenance mark shared by the assets list, the findings list, both detail banners and
 * the finding's Asset card: each source once, side by side in the given order, titled with its
 * name, the initial standing for a source with no logo of its own. A person glyph stands for `user`,
 * alone when nothing reports it.
 */
export const SourceStack: FunctionComponent<SourceStackProps> = ({ sources: reported, className }) => {
  const sources = [...new Set(reported)];
  if (sources.length === 0) {
    return <span className={className}><PersonMark /></span>;
  }
  const hidden = sources.slice(MARKS_SHOWN);
  const hiddenNames = formatList(hidden.map((source) => (source === PERSON_SOURCE ? t`Set by user` : reportingSourceName(source))));
  return (
    <div className={`flex items-center gap-1.5 ${className ?? ''}`}>
      {sources.slice(0, MARKS_SHOWN).map((source) => <SourceMark key={source} source={source} />)}
      {hidden.length > 0 && (
        <Text as="span" variant="content-compact" title={hiddenNames} aria-label={hiddenNames} className="rounded-full border border-elevation-subtle px-1.5 text-default-secondary">
          +{hidden.length}
        </Text>
      )}
    </div>
  );
};
