import { Alert } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { LayerWarning } from '../utils/layer-utils';

const warningText = (warning: LayerWarning, layerName: string, controlName: string): string => {
  switch (warning) {
    case 'control-absent':
      return t`${layerName} is declared in place while ${controlName}, the control it is a layer of, is declared absent. The figures count none of its declaration, only the assets a test saw passing.`;
    case 'above-control-coverage':
      return t`${layerName} is declared on more of your estate than ${controlName}, the control it is a layer of, which it cannot exceed. The figures count it at the coverage of ${controlName}, and the assets a test saw passing.`;
  }
};

/** A layer declared beyond its control, said where the reader sees the layer. */
export const LayerWarningText: FunctionComponent<{
  warning: LayerWarning,
  layerName: string,
  controlName: string,
  /** 1 on a layer-2 host, a drawer. */
  elevation?: 1 | 2,
}> = ({ warning, layerName, controlName, elevation }) => (
  <Alert severity="warning" elevation={elevation} title={warningText(warning, layerName, controlName)} />
);
