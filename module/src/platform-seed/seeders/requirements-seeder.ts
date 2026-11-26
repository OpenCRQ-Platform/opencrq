import {
  BusinessValueCategory_DataEntrustedByOthers,
  BusinessValueCategory_FundsAndAssetsHeldForOthers,
  BusinessValueCategory_ServicesUnderCommitments,
} from '../../modules/business-value-categories/data/business-value-categories-ids';
import {
  LossDriver_ContractualPenalties,
  LossDriver_LitigationDefense,
  LossDriver_NotificationCallHandling,
  LossDriver_RegulatoryFines,
} from '../../modules/loss-drivers/data';
import { interestedParties, requirementInterestedParties } from '../../modules/interested-parties/schema';
import { requirementLossDriverActivations, requirements, requirementTargets } from '../../modules/requirements/schema';
import { deriveSeedId } from '../../seed-ids';
import {
  Organization_AcmeAsia,
  Organization_AcmeCorp,
  Organization_AcmeEurope,
  InterestedParty_AcmeAsiaCustomsAuthority,
  InterestedParty_AcmeCorpClients,
  InterestedParty_AcmeCorpCompetentAuthority,
  InterestedParty_AcmeCorpDataSubjects,
  InterestedParty_AcmeCorpLoanApplicants,
  InterestedParty_AcmeCorpPaymentServiceUsers,
  InterestedParty_AcmeCorpPrudentialSupervisor,
  InterestedParty_AcmeCorpSupervisoryAuthority,
  InterestedParty_AcmeEuropeDataSubjects,
  InterestedParty_AcmeEuropeSupervisoryAuthority,
  InterestedParty_TarnwickB2bCustomers,
  Organization_Tarnwick,
  PrimaryAsset_CreditDecisionProcess,
  PrimaryAsset_CustomerAccountData,
  PrimaryAsset_EuCustomerData,
  PrimaryAsset_ProductionPlanning,
  Requirement_AcmeAsiaTradeRecords,
  Requirement_AcmeClientFundsSafeguarding,
  Requirement_AcmeCreditDecisionsExplained,
  Requirement_AcmeEuropeGdprCustomerData,
  Requirement_AcmeGdprCustomerData,
  Requirement_AcmePaymentServicesContinuity,
  Requirement_TarnwickDelivery48h,
  RequirementTarget_AcmeAsiaTradeRecordsEntrustedData,
  RequirementTarget_AcmeClientFundsHeld,
  RequirementTarget_AcmeCreditDecisionProcess,
  RequirementTarget_AcmeEuropeGdprCustomerData,
  RequirementTarget_AcmeGdprCustomerAccounts,
  RequirementTarget_AcmePaymentServicesCommitments,
  RequirementTarget_TarnwickDeliveryPlanning,
  Tenant_Acme,
  Tenant_Tarnwick,
} from '../data/ids';
import { registerPlatformSeed } from '../platform-seed-registry';

/**
 * The delivery commitment is broken by Tarnwick's destructive attack, and the Acme Bank GDPR
 * obligation and the client funds safeguarding (through the business resource both core banking
 * assets carry) by the core banking data breach. The other requirements are left unbroken on purpose:
 * the scenarios on their targets reach none of the criteria they protect. The safeguarding opens the
 * same drivers as the GDPR obligation, which that scenario already proposes, so no seeded estimate or
 * run moves with these rows. The Acme Asia trade records are broken by the trade finance ransomware,
 * and are all that draws Trade Finance on the primary asset graph, which depends on no other asset.
 */
registerPlatformSeed('requirements', async ({ db }) => {
  const gdpr = {
    description: 'Personal data of customers is processed under the GDPR: a breach of its confidentiality or integrity is notifiable and exposes the bank to fines.',
    protectsConfidentiality: true,
    protectsIntegrity: true,
    protectsAvailability: false,
  };

  const party = (id: string, tenantId: string, organizationId: string, name: string, kind: (typeof interestedParties.$inferInsert)['kind']) => ({ id, tenantId, organizationId, name, kind });
  await db.insert(interestedParties).values([
    party(InterestedParty_TarnwickB2bCustomers, Tenant_Tarnwick, Organization_Tarnwick, 'B2B customers', 'customer'),
    party(InterestedParty_AcmeCorpDataSubjects, Tenant_Acme, Organization_AcmeCorp, 'Data subjects', 'customer'),
    party(InterestedParty_AcmeCorpSupervisoryAuthority, Tenant_Acme, Organization_AcmeCorp, 'Supervisory authority', 'regulator'),
    party(InterestedParty_AcmeCorpClients, Tenant_Acme, Organization_AcmeCorp, 'Clients', 'customer'),
    party(InterestedParty_AcmeCorpPrudentialSupervisor, Tenant_Acme, Organization_AcmeCorp, 'Prudential supervisor', 'regulator'),
    party(InterestedParty_AcmeCorpPaymentServiceUsers, Tenant_Acme, Organization_AcmeCorp, 'Payment service users', 'customer'),
    party(InterestedParty_AcmeCorpCompetentAuthority, Tenant_Acme, Organization_AcmeCorp, 'National competent authority', 'regulator'),
    party(InterestedParty_AcmeCorpLoanApplicants, Tenant_Acme, Organization_AcmeCorp, 'Loan applicants', 'prospect'),
    party(InterestedParty_AcmeEuropeDataSubjects, Tenant_Acme, Organization_AcmeEurope, 'Data subjects', 'customer'),
    party(InterestedParty_AcmeEuropeSupervisoryAuthority, Tenant_Acme, Organization_AcmeEurope, 'Supervisory authority', 'regulator'),
    party(InterestedParty_AcmeAsiaCustomsAuthority, Tenant_Acme, Organization_AcmeAsia, 'Customs authority', 'regulator'),
  ]);

  await db.insert(requirements).values([
    {
      id: Requirement_TarnwickDelivery48h,
      tenantId: Tenant_Tarnwick,
      organizationId: Organization_Tarnwick,
      name: '48-hour delivery',
      description: 'Framework agreements promise delivery within 48 hours of order, with penalties per day late.',
      protectsConfidentiality: false,
      protectsIntegrity: false,
      protectsAvailability: true,
    },
    { id: Requirement_AcmeGdprCustomerData, tenantId: Tenant_Acme, organizationId: Organization_AcmeCorp, name: 'GDPR on customer data', ...gdpr },
    { id: Requirement_AcmeEuropeGdprCustomerData, tenantId: Tenant_Acme, organizationId: Organization_AcmeEurope, name: 'GDPR on European customer data', ...gdpr },
    {
      id: Requirement_AcmeClientFundsSafeguarding,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeCorp,
      name: 'Safeguarding of client funds',
      description: 'Funds held for clients are kept apart and accounted for exactly: a disclosure or an alteration of their records is reported to the supervisor.',
      protectsConfidentiality: true,
      protectsIntegrity: true,
      protectsAvailability: false,
    },
    {
      id: Requirement_AcmePaymentServicesContinuity,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeCorp,
      name: 'Payment services continuity',
      description: 'Payment services stay available within the recovery times agreed with users and notified to the competent authority.',
      protectsConfidentiality: false,
      protectsIntegrity: false,
      protectsAvailability: true,
    },
    {
      id: Requirement_AcmeCreditDecisionsExplained,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeCorp,
      name: 'Credit decisions explained to applicants',
      description: 'Every credit decision can be explained from the data it was taken on, which must stay unaltered.',
      protectsConfidentiality: false,
      protectsIntegrity: true,
      protectsAvailability: false,
    },
    {
      id: Requirement_AcmeAsiaTradeRecords,
      tenantId: Tenant_Acme,
      organizationId: Organization_AcmeAsia,
      name: 'Trade documents kept five years',
      description: 'Letters of credit and bills of lading entrusted by clients are kept intact and retrievable for five years.',
      protectsConfidentiality: false,
      protectsIntegrity: true,
      protectsAvailability: true,
    },
  ]);

  await db.insert(requirementTargets).values([
    { id: RequirementTarget_TarnwickDeliveryPlanning, tenantId: Tenant_Tarnwick, requirementId: Requirement_TarnwickDelivery48h, primaryAssetId: PrimaryAsset_ProductionPlanning },
    { id: RequirementTarget_AcmeGdprCustomerAccounts, tenantId: Tenant_Acme, requirementId: Requirement_AcmeGdprCustomerData, primaryAssetId: PrimaryAsset_CustomerAccountData },
    { id: RequirementTarget_AcmeEuropeGdprCustomerData, tenantId: Tenant_Acme, requirementId: Requirement_AcmeEuropeGdprCustomerData, primaryAssetId: PrimaryAsset_EuCustomerData },
    {
      id: RequirementTarget_AcmeClientFundsHeld,
      tenantId: Tenant_Acme,
      requirementId: Requirement_AcmeClientFundsSafeguarding,
      businessValueCategoryId: deriveSeedId(Tenant_Acme, BusinessValueCategory_FundsAndAssetsHeldForOthers),
    },
    {
      id: RequirementTarget_AcmePaymentServicesCommitments,
      tenantId: Tenant_Acme,
      requirementId: Requirement_AcmePaymentServicesContinuity,
      businessValueCategoryId: deriveSeedId(Tenant_Acme, BusinessValueCategory_ServicesUnderCommitments),
    },
    { id: RequirementTarget_AcmeCreditDecisionProcess, tenantId: Tenant_Acme, requirementId: Requirement_AcmeCreditDecisionsExplained, primaryAssetId: PrimaryAsset_CreditDecisionProcess },
    {
      id: RequirementTarget_AcmeAsiaTradeRecordsEntrustedData,
      tenantId: Tenant_Acme,
      requirementId: Requirement_AcmeAsiaTradeRecords,
      businessValueCategoryId: deriveSeedId(Tenant_Acme, BusinessValueCategory_DataEntrustedByOthers),
    },
  ]);

  const owed = (tenantId: string, requirementId: string, interestedPartyIds: Array<string>) =>
    interestedPartyIds.map((interestedPartyId) => ({ tenantId, requirementId, interestedPartyId }));
  await db.insert(requirementInterestedParties).values([
    ...owed(Tenant_Tarnwick, Requirement_TarnwickDelivery48h, [InterestedParty_TarnwickB2bCustomers]),
    ...owed(Tenant_Acme, Requirement_AcmeGdprCustomerData, [InterestedParty_AcmeCorpDataSubjects, InterestedParty_AcmeCorpSupervisoryAuthority]),
    ...owed(Tenant_Acme, Requirement_AcmeEuropeGdprCustomerData, [InterestedParty_AcmeEuropeDataSubjects, InterestedParty_AcmeEuropeSupervisoryAuthority]),
    ...owed(Tenant_Acme, Requirement_AcmeClientFundsSafeguarding, [InterestedParty_AcmeCorpClients, InterestedParty_AcmeCorpPrudentialSupervisor]),
    ...owed(Tenant_Acme, Requirement_AcmePaymentServicesContinuity, [InterestedParty_AcmeCorpPaymentServiceUsers, InterestedParty_AcmeCorpCompetentAuthority]),
    ...owed(Tenant_Acme, Requirement_AcmeCreditDecisionsExplained, [InterestedParty_AcmeCorpLoanApplicants]),
    ...owed(Tenant_Acme, Requirement_AcmeAsiaTradeRecords, [InterestedParty_AcmeAsiaCustomsAuthority]),
  ]);

  const acme = (catalogIds: Array<string>) => catalogIds.map((catalogId) => deriveSeedId(Tenant_Acme, catalogId));
  const acmeGdprDrivers = acme([LossDriver_RegulatoryFines, LossDriver_NotificationCallHandling]);
  const activations = (requirementId: string, lossDriverIds: Array<string>) => lossDriverIds.map((lossDriverId) => ({ tenantId: Tenant_Acme, requirementId, lossDriverId }));
  await db.insert(requirementLossDriverActivations).values([
    { tenantId: Tenant_Tarnwick, requirementId: Requirement_TarnwickDelivery48h, lossDriverId: deriveSeedId(Tenant_Tarnwick, LossDriver_ContractualPenalties) },
    ...activations(Requirement_AcmeGdprCustomerData, acmeGdprDrivers),
    ...activations(Requirement_AcmeEuropeGdprCustomerData, acmeGdprDrivers),
    ...activations(Requirement_AcmeClientFundsSafeguarding, acmeGdprDrivers),
    ...activations(Requirement_AcmePaymentServicesContinuity, acme([LossDriver_ContractualPenalties, LossDriver_RegulatoryFines])),
    ...activations(Requirement_AcmeCreditDecisionsExplained, acme([LossDriver_LitigationDefense])),
    ...activations(Requirement_AcmeAsiaTradeRecords, acme([LossDriver_RegulatoryFines])),
  ]);
});
