import { Button, Input } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { FunctionComponent, Ref } from 'react';
import { useState } from 'react';
import { uuidv7 } from 'uuidv7';
import type { InterestedPartyKind } from '@app/module/client';
import { MultiSelectField, SingleSelectField } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { interestedPartyKindOptions } from '../interested-party-kind-labels';

interface InterestedPartiesFieldProps {
  organizationId: string,
  value: Array<string>,
  onChange: (value: Array<string>) => void,
  onBlur?: () => void,
  inputRef?: Ref<HTMLInputElement>,
  error?: string,
}

/** The parties of a risk scope to choose from, with a row to name a missing one without leaving the form. */
export const InterestedPartiesField: FunctionComponent<InterestedPartiesFieldProps> = ({
  organizationId, value, onChange, onBlur, inputRef, error,
}) => {
  const trpc = useTRPC();
  const { data: parties } = useQuery(trpc.interestedParties.getInterestedParties.queryOptions({ organizationId }));
  const [created, setCreated] = useState<Array<{ label: string, value: string }>>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<InterestedPartyKind>('customer');

  const stored = (parties ?? []).map((party) => ({ label: party.name, value: party.id }));
  const options = [...stored, ...created.filter((option) => !stored.some((known) => known.value === option.value))];

  const createParty = useMutation(trpc.interestedParties.createInterestedParty.mutationOptions({
    meta: { successMessage: msg`Interested party created successfully.` },
  }));

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed === '' || createParty.isPending) {
      return;
    }
    const id = uuidv7();
    createParty.mutate({ id, organizationId, name: trimmed, description: null, kind }, {
      onSuccess: () => {
        setCreated([...created, { label: trimmed, value: id }]);
        onChange([...value, id]);
        setName('');
        setCreating(false);
      },
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <MultiSelectField
        options={options}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        inputRef={inputRef}
        required
        label={t`Interested parties`}
        placeholder={t`Select interested parties`}
        emptyMessage={t`No interested parties found`}
        error={error}
      />
      {creating
        ? (
          <div className="flex flex-col gap-2 rounded-md border border-border-default p-3">
            <Input
              label={t`New interested party`}
              placeholder={t`e.g. key customers, the data protection authority`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <SingleSelectField
              options={interestedPartyKindOptions()}
              value={kind}
              onChange={(next) => setKind(interestedPartyKindOptions().find((option) => option.value === next)?.value ?? 'customer')}
              clearable={false}
              label={t`Kind`}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" priority="tertiary" size="sm" onClick={() => setCreating(false)}>{t`Cancel`}</Button>
              <Button type="button" priority="secondary" size="sm" disabled={name.trim() === '' || createParty.isPending} onClick={submit}>{t`Add`}</Button>
            </div>
          </div>
        )
        : (
          <div>
            <Button type="button" priority="tertiary" size="sm" startIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              {t`Create an interested party`}
            </Button>
          </div>
        )}
    </div>
  );
};
