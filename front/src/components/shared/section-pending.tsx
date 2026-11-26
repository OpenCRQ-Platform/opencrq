import { Paper, Spinner, Text } from '@filigran/design-system';
import type { FunctionComponent } from 'react';

/** A section of a one-page detail while what it is built from loads. */
export const SectionPending: FunctionComponent<{ title: string }> = ({ title }) => (
  <section className="flex flex-col gap-3">
    <Text variant="title-md" as="h2" className="m-0">{title}</Text>
    <Paper className="flex justify-center p-10"><Spinner /></Paper>
  </section>
);
