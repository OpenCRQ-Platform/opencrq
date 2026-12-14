import { t } from '@lingui/core/macro';
import type { ScorePart } from '@app/module/client';
import type { FunctionComponent } from 'react';
import type { FindingScoreBreakdown } from '../finding-score-section';
import type { FactorSubject } from './factor-explanations';
import { columnTitle } from '../column-vocabulary';
import { scorePartLabel } from '../factor-labels';
import { CompositionExplanation } from './composition-explanation';
import { ExplanationDialogButton } from './explanation-dialog';
import {
  ExploitationControlsExplanation,
  ImpactControlsExplanation,
  PotentialImpactExplanation,
  ReachabilityExplanation,
  ThreatExplanation,
} from './factor-explanations';
import { ExploitabilityExplanation, ImpactExplanation } from './part-explanations';

export type ExplanationSubject = 'score' | ScorePart | FactorSubject;

const subjectTitle = (subject: ExplanationSubject): string => {
  switch (subject) {
    case 'score': return t`Finding score`;
    case 'exploitability': case 'impact': return scorePartLabel(subject);
    case 'reachability': case 'threat': case 'potentialImpact': return columnTitle(subject);
    case 'exploitationControls': return t`Controls against the exploitation`;
    case 'impactControls': return t`Controls against the impact`;
  }
};

/**
 * One name per trigger, because a screen reader lists the buttons of a page side by side and
 * identical names name nothing.
 */
const subjectTriggerLabel = (subject: ExplanationSubject): string => {
  switch (subject) {
    case 'exploitability': return t`How the exploitability is computed`;
    case 'impact': return t`How the impact is computed`;
    case 'score': return t`How the finding score is computed`;
    case 'reachability': return t`How the reachability is computed`;
    case 'threat': return t`How the threat is computed`;
    case 'exploitationControls': return t`How the controls against the exploitation are computed`;
    case 'potentialImpact': return t`How the potential impact is computed`;
    case 'impactControls': return t`How the controls against the impact are computed`;
  }
};

const ExplanationBody: FunctionComponent<{
  subject: ExplanationSubject,
  finding: FindingScoreBreakdown,
}> = ({ subject, finding }) => {
  switch (subject) {
    case 'exploitability': return <ExploitabilityExplanation finding={finding} />;
    case 'impact': return <ImpactExplanation finding={finding} />;
    case 'score': return <CompositionExplanation finding={finding} />;
    case 'reachability': return <ReachabilityExplanation finding={finding} />;
    case 'threat': return <ThreatExplanation finding={finding} />;
    case 'exploitationControls': return <ExploitationControlsExplanation finding={finding} />;
    case 'potentialImpact': return <PotentialImpactExplanation finding={finding} />;
    case 'impactControls': return <ImpactControlsExplanation finding={finding} />;
  }
};

export const ScoreInfoButton: FunctionComponent<{
  subject: ExplanationSubject,
  finding: FindingScoreBreakdown,
  className?: string,
}> = ({ subject, finding, className }) => (
  <ExplanationDialogButton triggerLabel={subjectTriggerLabel(subject)} title={subjectTitle(subject)} className={className}>
    <ExplanationBody subject={subject} finding={finding} />
  </ExplanationDialogButton>
);
