import { and, eq, inArray } from 'drizzle-orm';
import { dependencyResourceTypes, primaryToPrimaryLinks, supportToPrimaryLinks, supportToSupportLinks } from '../../modules/asset-dependencies/schema';
import {
  PrimaryAsset_AmlKycProcess,
  PrimaryAsset_CardTransactionData,
  PrimaryAsset_CreditDecisionProcess,
  PrimaryAsset_CustomerAccountData,
  PrimaryAsset_EuCustomerData,
  PrimaryAsset_InterbankPayment,
  PrimaryAsset_InvestmentPortfolio,
  PrimaryAsset_ManufacturingData,
  PrimaryAsset_ProductionPlanning,
  PrimaryAsset_SecuritiesTrading,
  PrimaryToPrimaryLink_AccountDataOnCreditDecision,
  PrimaryToPrimaryLink_EuDataOnAmlKyc,
  PrimaryToPrimaryLink_PaymentOnAccountData,
  PrimaryToPrimaryLink_PaymentOnCreditDecision,
  PrimaryToPrimaryLink_PlanningOnManufacturing,
  PrimaryToPrimaryLink_TradingOnPortfolio,
  SupportingAsset_AmlPlatform,
  SupportingAsset_AzureCloud,
  SupportingAsset_BackupDr,
  SupportingAsset_CardAuthEngine,
  SupportingAsset_CoreBanking,
  SupportingAsset_CorporateWan,
  SupportingAsset_DatacenterFrankfurt,
  SupportingAsset_DatacenterParis,
  SupportingAsset_Firewall,
  SupportingAsset_InternetBanking,
  SupportingAsset_ItOpsTeam,
  SupportingAsset_KubernetesAks,
  SupportingAsset_LoadBalancer,
  SupportingAsset_MobileBanking,
  SupportingAsset_OracleExadata,
  SupportingAsset_PaymentGateway,
  SupportingAsset_TradingPlatform,
  SupportingToPrimaryLink_AmlExecutesKyc,
  SupportingToPrimaryLink_AmlProcessesEu,
  SupportingToPrimaryLink_CardProcessesTransactions,
  SupportingToPrimaryLink_CbsExecutesCredit,
  SupportingToPrimaryLink_CbsProcessesPayment,
  SupportingToPrimaryLink_CbsStoresAccount,
  SupportingToPrimaryLink_GatewayExecutesPayment,
  SupportingToPrimaryLink_GatewayTransmitsEu,
  SupportingToPrimaryLink_ItOpsSupportsPayment,
  SupportingToPrimaryLink_MobileProcessesAccount,
  SupportingToPrimaryLink_OracleStoresAccount,
  SupportingToPrimaryLink_PortalProcessesAccount,
  SupportingToPrimaryLink_TradingExecutesSecurities,
  SupportingToPrimaryLink_TradingStoresPortfolio,
  SupportingToSupportingLink_AzureHostsK8s,
  SupportingToSupportingLink_BackupProtectsOracle,
  SupportingToSupportingLink_DcContainsFw,
  SupportingToSupportingLink_DcHostsCbs,
  SupportingToSupportingLink_DcHostsOracle,
  SupportingToSupportingLink_DrdcHostsBackup,
  SupportingToSupportingLink_FwProtectsCbs,
  SupportingToSupportingLink_FwProtectsOracle,
  SupportingToSupportingLink_K8sHostsCard,
  SupportingToSupportingLink_K8sHostsGateway,
  SupportingToSupportingLink_K8sHostsMobile,
  SupportingToSupportingLink_K8sHostsPortal,
  SupportingToSupportingLink_LbServesPortal,
  SupportingToSupportingLink_WanConnectsDc,
  Tenant_Acme,
  Tenant_Tarnwick,
} from '../data/ids';
import { registerPlatformSeed } from '../platform-seed-registry';

registerPlatformSeed('asset-dependencies', async ({ db }) => {
  await db.insert(supportToPrimaryLinks).values([
    { id: SupportingToPrimaryLink_CbsStoresAccount, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_CoreBanking, primaryAssetId: PrimaryAsset_CustomerAccountData, roles: ['stores', 'processes'] },
    { id: SupportingToPrimaryLink_CbsExecutesCredit, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_CoreBanking, primaryAssetId: PrimaryAsset_CreditDecisionProcess, roles: ['performs'] },
    { id: SupportingToPrimaryLink_CbsProcessesPayment, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_CoreBanking, primaryAssetId: PrimaryAsset_InterbankPayment, roles: ['processes'] },
    { id: SupportingToPrimaryLink_PortalProcessesAccount, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_InternetBanking, primaryAssetId: PrimaryAsset_CustomerAccountData, roles: ['processes', 'reads'] },
    { id: SupportingToPrimaryLink_MobileProcessesAccount, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_MobileBanking, primaryAssetId: PrimaryAsset_CustomerAccountData, roles: ['unknown'] },
    { id: SupportingToPrimaryLink_GatewayExecutesPayment, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_PaymentGateway, primaryAssetId: PrimaryAsset_InterbankPayment, roles: ['transmits', 'performs'] },
    { id: SupportingToPrimaryLink_GatewayTransmitsEu, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_PaymentGateway, primaryAssetId: PrimaryAsset_EuCustomerData, roles: ['transmits'] },
    { id: SupportingToPrimaryLink_AmlExecutesKyc, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_AmlPlatform, primaryAssetId: PrimaryAsset_AmlKycProcess, roles: ['performs'] },
    { id: SupportingToPrimaryLink_AmlProcessesEu, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_AmlPlatform, primaryAssetId: PrimaryAsset_EuCustomerData, roles: ['processes'] },
    { id: SupportingToPrimaryLink_TradingStoresPortfolio, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_TradingPlatform, primaryAssetId: PrimaryAsset_InvestmentPortfolio, roles: ['stores'] },
    { id: SupportingToPrimaryLink_TradingExecutesSecurities, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_TradingPlatform, primaryAssetId: PrimaryAsset_SecuritiesTrading, roles: ['performs'] },
    { id: SupportingToPrimaryLink_CardProcessesTransactions, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_CardAuthEngine, primaryAssetId: PrimaryAsset_CardTransactionData, roles: ['processes'] },
    { id: SupportingToPrimaryLink_OracleStoresAccount, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_OracleExadata, primaryAssetId: PrimaryAsset_CustomerAccountData, roles: ['stores'] },
    { id: SupportingToPrimaryLink_ItOpsSupportsPayment, tenantId: Tenant_Acme, supportingAssetId: SupportingAsset_ItOpsTeam, primaryAssetId: PrimaryAsset_InterbankPayment, roles: ['administers', 'supports_availability'] },
  ]);

  await db.insert(supportToSupportLinks).values([
    { id: SupportingToSupportingLink_DcHostsOracle, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_DatacenterParis, dependentAssetId: SupportingAsset_OracleExadata },
    { id: SupportingToSupportingLink_DcHostsCbs, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_DatacenterParis, dependentAssetId: SupportingAsset_CoreBanking },
    { id: SupportingToSupportingLink_DcContainsFw, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_DatacenterParis, dependentAssetId: SupportingAsset_Firewall },
    { id: SupportingToSupportingLink_DrdcHostsBackup, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_DatacenterFrankfurt, dependentAssetId: SupportingAsset_BackupDr },
    { id: SupportingToSupportingLink_AzureHostsK8s, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_AzureCloud, dependentAssetId: SupportingAsset_KubernetesAks },
    { id: SupportingToSupportingLink_K8sHostsPortal, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_KubernetesAks, dependentAssetId: SupportingAsset_InternetBanking },
    { id: SupportingToSupportingLink_K8sHostsMobile, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_KubernetesAks, dependentAssetId: SupportingAsset_MobileBanking },
    { id: SupportingToSupportingLink_K8sHostsGateway, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_KubernetesAks, dependentAssetId: SupportingAsset_PaymentGateway },
    { id: SupportingToSupportingLink_K8sHostsCard, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_KubernetesAks, dependentAssetId: SupportingAsset_CardAuthEngine },
    { id: SupportingToSupportingLink_FwProtectsCbs, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_Firewall, dependentAssetId: SupportingAsset_CoreBanking },
    { id: SupportingToSupportingLink_FwProtectsOracle, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_Firewall, dependentAssetId: SupportingAsset_OracleExadata },
    { id: SupportingToSupportingLink_LbServesPortal, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_LoadBalancer, dependentAssetId: SupportingAsset_InternetBanking },
    { id: SupportingToSupportingLink_WanConnectsDc, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_CorporateWan, dependentAssetId: SupportingAsset_DatacenterParis },
    { id: SupportingToSupportingLink_BackupProtectsOracle, tenantId: Tenant_Acme, providerAssetId: SupportingAsset_BackupDr, dependentAssetId: SupportingAsset_OracleExadata },
  ]);

  // The tenant was given its resource types, in English, when it was created.
  const acmeTypes = await db.select({ id: dependencyResourceTypes.id, name: dependencyResourceTypes.name }).from(dependencyResourceTypes)
    .where(and(eq(dependencyResourceTypes.tenantId, Tenant_Acme), inArray(dependencyResourceTypes.name, ['Finance', 'Information', 'Supplier', 'IT'])));
  const acmeType = (name: string) => {
    const type = acmeTypes.find((candidate) => candidate.name === name);
    if (type === undefined) {
      throw new Error(`[platform-seed] Acme Bank has no dependency resource type ${name}`);
    }
    return type.id;
  };
  await db.insert(primaryToPrimaryLinks).values([
    { id: PrimaryToPrimaryLink_PaymentOnCreditDecision, tenantId: Tenant_Acme, dependentAssetId: PrimaryAsset_InterbankPayment, providerAssetId: PrimaryAsset_CreditDecisionProcess, strength: 'important', dependencyResourceTypeId: acmeType('Finance') },
    { id: PrimaryToPrimaryLink_AccountDataOnCreditDecision, tenantId: Tenant_Acme, dependentAssetId: PrimaryAsset_CustomerAccountData, providerAssetId: PrimaryAsset_CreditDecisionProcess, strength: 'minor', dependencyResourceTypeId: acmeType('Information') },
    { id: PrimaryToPrimaryLink_EuDataOnAmlKyc, tenantId: Tenant_Acme, dependentAssetId: PrimaryAsset_EuCustomerData, providerAssetId: PrimaryAsset_AmlKycProcess, strength: 'critical', dependencyResourceTypeId: acmeType('Supplier') },
    { id: PrimaryToPrimaryLink_TradingOnPortfolio, tenantId: Tenant_Acme, dependentAssetId: PrimaryAsset_SecuritiesTrading, providerAssetId: PrimaryAsset_InvestmentPortfolio, strength: 'critical', dependencyResourceTypeId: acmeType('IT') },
    { id: PrimaryToPrimaryLink_PlanningOnManufacturing, tenantId: Tenant_Tarnwick, dependentAssetId: PrimaryAsset_ProductionPlanning, providerAssetId: PrimaryAsset_ManufacturingData, strength: 'unknown' },
    // With the credit decision link, a chain two links long that a primary asset's graph walks past its first level.
    { id: PrimaryToPrimaryLink_PaymentOnAccountData, tenantId: Tenant_Acme, dependentAssetId: PrimaryAsset_InterbankPayment, providerAssetId: PrimaryAsset_CustomerAccountData, strength: 'critical', dependencyResourceTypeId: acmeType('Information') },
  ]);
});
