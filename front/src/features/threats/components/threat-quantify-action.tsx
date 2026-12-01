import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { GapIcon } from '../../../components/ui/gap-icon';

interface ThreatQuantifyActionProps {
  /** The threat's best matching attack outcome, the one its risk scenario should quantify. */
  attackOutcomeId: string,
  outcomeName: string,
}

/**
 * The cross-module action a threat page offers: "Quantify risk" opens the risk scenario wizard with
 * the threat's best matching outcome prefilled, so a threat seen in OpenCTI or simulated in OpenAEV
 * becomes a quantified scenario in two clicks. Shown only when an outcome matches.
 */
export const ThreatQuantifyAction: FunctionComponent<ThreatQuantifyActionProps> = ({ attackOutcomeId, outcomeName }) => (
  <TooltipHintProvider>
    <TooltipHint hint={t`Create a risk scenario for ${outcomeName}`}>
      <Button asChild priority="secondary">
        <Link
          from="/$tenantId/{-$organizationId}"
          to="/$tenantId/{-$organizationId}/risk-scenarios/create"
          search={{ attackOutcomeId }}
        >
          <GapIcon name="calculator" size={16} className="shrink-0" />
          {t`Quantify risk`}
        </Link>
      </Button>
    </TooltipHint>
  </TooltipHintProvider>
);
