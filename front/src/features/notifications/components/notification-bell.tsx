import { Button, IconButton, Text } from '@filigran/design-system';
import { Link } from '@tanstack/react-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
// FDS-WORKAROUND #3 (fds-migration/LIBRARY-FEEDBACK.md)
import { Popover, PopoverContent, PopoverTrigger } from '../../../components/legacy-ui';
import { NotificationsOutlinedIcon } from '../../../components/shared/top-bar-icons';
import { useTRPC } from '../../../lib';
import { useOptionalTenant } from '../../../providers';
import { NotificationList } from './notification-list';

export const NotificationBell: FunctionComponent = () => {
  const trpc = useTRPC();
  const [open, setOpen] = useState(false);
  const tenantContext = useOptionalTenant();
  const close = () => setOpen(false);
  const { data: countData } = useQuery(trpc.notifications.getUnreadCount.queryOptions());
  const { data } = useQuery(trpc.notifications.getNotifications.queryOptions(
    { offset: 0, limit: 5 },
  ));

  const markAllAsRead = useMutation(trpc.notifications.markAllAsRead.mutationOptions({
    meta: { skipSuccessToast: true },
  }));

  const count = typeof countData === 'number' ? countData : 0;
  const items = data?.items ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <span className="relative inline-flex">
        <PopoverTrigger asChild>
          <IconButton
            priority="tertiary"
            aria-label={t`Notifications`}
            icon={<NotificationsOutlinedIcon />}
          />
        </PopoverTrigger>
        {count > 0 && (
          <Text variant="content-caption" className="pointer-events-none absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-feedback-error-primary font-bold text-negative-primary">
            {count > 99 ? '99+' : count}
          </Text>
        )}
      </span>
      <PopoverContent align="end" className="w-[380px] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <Text as="h3" variant="title-xs"><Trans>Notifications</Trans></Text>
          <Button
            priority="tertiary"
            size="sm"
            loading={markAllAsRead.isPending}
            disabled={count === 0}
            onClick={() => markAllAsRead.mutate()}
          >
            <Trans>Mark all as read</Trans>
          </Button>
        </div>

        <NotificationList notifications={items} tenantId={tenantContext?.tenantId} onNavigate={close} />

        {tenantContext && (
          <div className="border-t px-4 py-2 text-center">
            <Link
              to="/$tenantId/{-$organizationId}/notifications"
              params={{ tenantId: tenantContext.tenantId }}
              className="text-default-secondary hover:text-default-primary"
              onClick={close}
            >
              <Text as="span" variant="content-compact"><Trans>View all notifications</Trans></Text>
            </Link>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
