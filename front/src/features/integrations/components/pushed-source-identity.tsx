import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { ProductMark, productName } from '../../xtm/xtm-counterparts';
import { XTM_ONE_SOURCE_TYPE } from '../pushed-source-utils';

/** The source type is a pushed source's name everywhere, XTM One's being the product's own. */
export const pushedSourceName = (source: { sourceType: string }): string =>
  (source.sourceType === XTM_ONE_SOURCE_TYPE ? productName('xtmone') : source.sourceType);

export const pushedSourceDescription = (source: { sourceType: string, description: string | null }): string =>
  (source.sourceType === XTM_ONE_SOURCE_TYPE ? t`Findings the scanners connected to XTM One push to OpenCRQ.` : source.description ?? '');

/** The XTM One mark, or the generic connector icon an external connector shows wherever a source does. */
export const PushedSourceMark: FunctionComponent<{ sourceType: string, size: number }> = ({ sourceType, size }) => (
  sourceType === XTM_ONE_SOURCE_TYPE
    ? <ProductMark product="xtmone" size={size} />
    : <span className="flex items-center justify-center" style={{ width: size, height: size }}><Icon name="puzzle" size={16} aria-hidden className="size-full" /></span>
);
