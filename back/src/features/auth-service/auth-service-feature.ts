import { authService, createServices, notificationsService, tenantsService } from '@app/module';
import { getEdition, whenEditionResolved } from '../edition';
import { dbEngine } from '../../engines/db';
import { httpServerEngine } from '../../engines/http-server';
import { registerFeature } from '../features-manager';
import { getXtmOneSettings } from '../xtm-one/xtm-one-config';
import { endSessionUrl } from '../xtm-sign-in/xtm-sign-in';
import { getSignInClientId, isXtmSignInReady, wasXtmSignInReady } from '../xtm-sign-in/xtm-sign-in-client';
import { authServiceRouter } from './auth-service-router';

const activateAuthService = () => {
  httpServerEngine.registerRouter(({ publicProcedure, protectedProcedure }) => {
    const { db } = dbEngine;
    const services = createServices([authService, notificationsService, tenantsService], db);

    return authServiceRouter(
      { publicProcedure, protectedProcedure },
      services,
      async () => {
        await whenEditionResolved();
        return getEdition();
      },
      async () => {
        const settings = getXtmOneSettings();
        return settings !== null && await wasXtmSignInReady(settings.url);
      },
      async () => {
        const settings = getXtmOneSettings();
        const clientId = getSignInClientId();
        // Asked for a fresh answer, at most 2 s: a hung XTM One must not hold the sign-out.
        if (!settings || !clientId || !(await isXtmSignInReady(settings.url))) {
          return null;
        }
        return endSessionUrl(settings, clientId).catch(() => null);
      },
    );
  });
};

registerFeature({
  key: 'authService',
  activate: activateAuthService,
});
