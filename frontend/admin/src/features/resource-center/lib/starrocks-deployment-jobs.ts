import type { StarRocksConnectionResponse } from '@/shared/api';
import type {
  StarRocksDeploymentJob,
  StarRocksDeploymentRecord,
} from '@/features/resource-center/types/starrocks-deployment-jobs';

export function activeStarRocksDeployments(job: StarRocksDeploymentJob | null) {
  return (job?.deployments ?? []).filter((deployment): deployment is StarRocksDeploymentRecord & { connectionId: number } => (
    Boolean(deployment.connectionId) && (deployment.deploymentStatus ?? '').toUpperCase() === 'DEPLOYED'
  ));
}

export function starRocksDeploymentsNeedingCleanup(job: StarRocksDeploymentJob | null, connectionId?: number) {
  return starRocksDeploymentsForConnection(job, connectionId).filter((deployment): deployment is StarRocksDeploymentRecord & { connectionId: number } => (
    Boolean(deployment.connectionId) && (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED'
  ));
}

export function hasStarRocksDeploymentsNeedingCleanup(job: StarRocksDeploymentJob | null) {
  return (job?.deployments ?? []).some((deployment) => (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED');
}

export function deployableStarRocksConnections(job: StarRocksDeploymentJob | null, connections: StarRocksConnectionResponse[]) {
  const deployedConnectionIds = new Set(activeStarRocksDeployments(job).map((deployment) => deployment.connectionId).filter(Boolean));
  return connections.filter((connection) => connection.id && !deployedConnectionIds.has(connection.id));
}

export function starRocksDeploymentsForConnection(job: StarRocksDeploymentJob | null, connectionId?: number) {
  if (!connectionId) return job?.deployments ?? [];
  return (job?.deployments ?? []).filter((deployment) => deployment.connectionId === connectionId);
}

export function activeStarRocksDeploymentsForConnection(job: StarRocksDeploymentJob | null, connectionId?: number) {
  return starRocksDeploymentsForConnection(job, connectionId).filter((deployment): deployment is StarRocksDeploymentRecord & { connectionId: number } => (
    Boolean(deployment.connectionId) && (deployment.deploymentStatus ?? '').toUpperCase() === 'DEPLOYED'
  ));
}
