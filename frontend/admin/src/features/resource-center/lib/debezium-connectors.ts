import type {
  DebeziumCdcJob,
  DebeziumCdcJobDeployment,
  DebeziumConnector,
} from '@/features/resource-center/types/debezium-connectors';

export function uninstallableDeployments(job: DebeziumCdcJob | null) {
  return (job?.deployments ?? []).filter((deployment): deployment is DebeziumCdcJobDeployment & { connectorId: number } => (
    Boolean(deployment.connectorId) && (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED'
  ));
}

export function activeDeployments(job: DebeziumCdcJob | null) {
  return (job?.deployments ?? []).filter((deployment) => {
    const status = (deployment.deploymentStatus ?? '').toUpperCase();
    return status === 'DEPLOYED';
  });
}

export function deploymentsForConnector(job: DebeziumCdcJob | null, connectorId?: number) {
  if (!connectorId) return job?.deployments ?? [];
  return (job?.deployments ?? []).filter((deployment) => deployment.connectorId === connectorId);
}

export function uninstallableDeploymentsForConnector(job: DebeziumCdcJob | null, connectorId?: number) {
  return deploymentsForConnector(job, connectorId).filter((deployment): deployment is DebeziumCdcJobDeployment & { connectorId: number } => (
    Boolean(deployment.connectorId) && (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED'
  ));
}

export function deployableConnectors(job: DebeziumCdcJob | null, connectors: DebeziumConnector[]) {
  const deployedConnectorIds = new Set(activeDeployments(job).map((deployment) => deployment.connectorId).filter(Boolean));
  return connectors.filter((connector) => connector.id && !deployedConnectorIds.has(connector.id));
}
