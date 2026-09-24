import { describe, expect, it } from 'vitest';
import { deployableConnectors, deploymentsForConnector, uninstallableDeployments } from './debezium-connectors';
import { activeStarRocksDeployments, deployableStarRocksConnections, starRocksDeploymentsForConnection } from './starrocks-deployment-jobs';

describe('跨实例部署列表', () => {
  it('StarRocks 已部署到 A 后仍可部署到 B，全局列表保留各实例记录', () => {
    const job = { deployments: [
      { connectionId: 1, deploymentStatus: 'DEPLOYED' },
      { connectionId: 2, deploymentStatus: 'FAILED' },
    ] };
    expect(deployableStarRocksConnections(job, [{ id: 1 }, { id: 2 }]).map(item => item.id)).toEqual([2]);
    expect(starRocksDeploymentsForConnection(job)).toHaveLength(2);
    expect(activeStarRocksDeployments(job).map(item => item.connectionId)).toEqual([1]);
  });

  it('Debezium 已部署到 A 后仍可部署到 B，卸载按实例记录选择', () => {
    const job = { deployments: [
      { connectorId: 1, deploymentStatus: 'DEPLOYED' },
      { connectorId: 2, deploymentStatus: 'UNINSTALLED' },
    ] };
    expect(deployableConnectors(job, [{ id: 1 }, { id: 2 }]).map(item => item.id)).toEqual([2]);
    expect(deploymentsForConnector(job)).toHaveLength(2);
    expect(uninstallableDeployments(job).map(item => item.connectorId)).toEqual([1]);
  });
});
