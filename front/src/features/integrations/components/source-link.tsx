import { Icon, Text } from '@filigran/design-system';
import type { FunctionComponent, ReactElement } from 'react';
import { EmptyValue } from '../../../components/ui/empty-value';
import { ProductMark, productName } from '../../xtm/xtm-counterparts';
import { getConnectorIconBySource, getConnectorNameBySource } from './connectors-list';

interface SourceLinkProps {
  /** The connector slug of the product the object lives in, or `xtmone`. */
  source: string,
  href: string | null,
  /** A short word naming the object in that product, such as "Relationship". */
  label: string,
}

/**
 * The Source cell of a table whose rows open OpenCRQ records: the object a row was read from, in the
 * product that holds it, opened in a new tab. Its click never reaches the row.
 */
export const SourceLink: FunctionComponent<SourceLinkProps> = ({ source, href, label }): ReactElement => {
  if (href === null) {
    return <EmptyValue />;
  }
  const xtmOne = source === 'xtmone';
  const product = xtmOne ? productName('xtmone') : getConnectorNameBySource(source) ?? source;
  const icon = xtmOne ? null : getConnectorIconBySource(source);
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      title={`${product}: ${label}`}
      onClick={(event) => event.stopPropagation()}
      className="inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline"
    >
      {xtmOne && <ProductMark product="xtmone" />}
      {icon !== null && <img src={icon} alt={product} className="h-4 w-4 shrink-0 rounded-full object-contain" />}
      <Text as="span" variant="content-compact-medium">{label}</Text>
      <Icon name="external-link" size={16} className="shrink-0" />
    </a>
  );
};
