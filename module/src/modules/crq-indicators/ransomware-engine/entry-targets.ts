import type { EntryEffectKey, EntryLineId, EntryTarget, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { entryColumnKey, targetColumnKey } from './worlds';

/** What one entry line holds under `entryTargets`, per attempt, and the controls it read. */
export interface TargetedEntry {
  readonly enter: number,
  readonly encrypted: number,
  readonly controls: ReadonlyArray<{ readonly controlId: string, readonly target: EntryTarget }>,
}

export interface TargetedEntryContext {
  readonly point: RansomwarePoint,
  readonly inputs: RansomwareEngineInputs,
  readonly config: RansomwareEngineConfig,
  readonly ease: number,
  /** Chance an exploitation attempt finds an open flaw and succeeds. */
  readonly open: number,
  readonly rightsPass: number,
  /** Reach, encrypt, then not contained. */
  readonly tail: number,
}

/**
 * The entry of one line read target by target: each control acts at its strength on the entry key
 * and its coverage of the target the technique lands on. One multi-factor counts on remote access,
 * the stronger of the identity platform's and the access broker's, and the firewall plays no part at
 * initial access, intrusion prevention and the web application firewall standing for it.
 */
export const targetedEntry = (line: EntryLineId, context: TargetedEntryContext): TargetedEntry => {
  const { point, inputs, config, ease, open, rightsPass, tail } = context;
  const constants = config.constants;
  const read: Array<{ controlId: string, target: EntryTarget }> = [];
  const effect = (controlId: string, key: EntryEffectKey, target: EntryTarget): number => {
    const strength = config.departures.sourcedEntryStrength
      ? point.entryStrength[entryColumnKey(controlId, key)] ?? point.strength[controlId] ?? 0
      : point.strength[controlId] ?? 0;
    const value = strength * (point.targetCoverage[targetColumnKey(controlId, target)] ?? point.coverage[controlId] ?? 0);
    if (value > 0 && !read.some((entry) => entry.controlId === controlId && entry.target === target)) {
      read.push({ controlId, target });
    }
    return value;
  };
  const stops = (controlId: string, key: EntryEffectKey, target: EntryTarget): number => 1 - effect(controlId, key, target) * ease;
  const exposed = (target: EntryTarget): boolean => inputs.exposedTargets.includes(target);

  /** A sign-in with a valid credential, admins facing privileged access on top: entered, and taken to encryption. */
  const signIn = (passEmployee: number, passPrivileged: number): { in: number, end: number } => {
    const privileged = point.adminShare * passPrivileged * stops('PAM', 'privileged-credential', 'privileged-accounts');
    return {
      in: privileged + (1 - point.adminShare) * passEmployee,
      end: (privileged + (1 - point.adminShare) * passEmployee * rightsPass) * tail,
    };
  };
  const accountSignIn = (key: EntryEffectKey) => signIn(stops('IDP', key, 'employee-accounts'), stops('IDP', key, 'privileged-accounts'));

  let enter = 0;
  let encrypted = 0;
  switch (line) {
    // `entryLinesOf` splits the remote entry under `entryTargets`, so the grouped line never reaches here.
    case 'T1190+T1133':
    case 'T1190': {
      const web = exposed('exposed-web-apps');
      const servers = exposed('exposed-servers');
      const webShare = web && servers ? constants.exploitedWebAppShare.value : (web ? 1 : 0);
      const serverShare = servers ? 1 - webShare : 0;
      enter = open * (
        (webShare > 0 ? webShare * stops('WAF', 'T1190', 'exposed-web-apps') : 0)
        + (serverShare > 0 ? serverShare * stops('IPS', 'T1190', 'exposed-servers') : 0)
      );
      encrypted = enter * rightsPass * tail;
      break;
    }
    case 'T1133': {
      if (!exposed('remote-access')) {
        break;
      }
      const remoteCredential = point.judgments.remoteServiceCredentialShare;
      const flaw = open * stops('ZTNA', 'T1133-flaw', 'remote-access') * stops('IPS', 'T1133-flaw', 'remote-access');
      const mfa = 1 - Math.max(effect('IDP', 'T1133-credential', 'remote-access'), effect('ZTNA', 'T1133-credential', 'remote-access')) * ease;
      const credential = signIn(mfa, mfa);
      enter = (1 - remoteCredential) * flaw + remoteCredential * credential.in;
      encrypted = (1 - remoteCredential) * flaw * rightsPass * tail + remoteCredential * credential.end;
      break;
    }
    case 'T1078': {
      const credential = accountSignIn('T1078');
      enter = point.judgments.validCredentialShare * credential.in;
      encrypted = point.judgments.validCredentialShare * credential.end;
      break;
    }
    case 'T1566': {
      if (inputs.people === null) {
        break;
      }
      const click = point.judgments.click * stops('SAT', 'T1566-click', 'mailboxes');
      const delivered = stops('SEG', 'T1566-delivery', 'mailboxes') * (1 - (1 - click) ** constants.campaignSize.value);
      const lure = point.judgments.credentialLureShare;
      const credential = accountSignIn('T1566-credential');
      enter = delivered * (lure * credential.in + (1 - lure));
      encrypted = delivered * (lure * credential.end + (1 - lure) * rightsPass * tail);
      break;
    }
    case 'T1189':
      enter = inputs.people === null ? 0 : constants.driveByEntry.value;
      encrypted = enter * rightsPass * tail;
      break;
    case 'T1195':
      enter = constants.supplyChainEntry.value;
      encrypted = enter * rightsPass * tail;
      break;
    case 'T1199':
      enter = constants.supplierEntry.value * stops('IDP', 'T1199', 'supplier-accounts') * stops('PAM', 'T1199', 'supplier-accounts');
      encrypted = enter * rightsPass * tail;
  }
  return { enter, encrypted, controls: read };
};
