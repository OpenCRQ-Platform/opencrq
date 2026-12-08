import type { FunctionComponent } from 'react';
import type { CapabilityDetail } from '../types/capability';
import { RendersUnusableSection } from './renders-unusable-section';
import { RendersUnusableTechniques } from './renders-unusable-techniques';

export const CapabilityRendersUnusableTab: FunctionComponent<{ capability: CapabilityDetail }> = ({ capability }) => (
  <div className="flex flex-col gap-4">
    <RendersUnusableSection links={capability.rendersUnusable} />
    <RendersUnusableTechniques links={capability.rendersUnusable} />
  </div>
);
