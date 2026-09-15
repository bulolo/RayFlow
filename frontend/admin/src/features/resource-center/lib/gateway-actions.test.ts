import { describe, expect, it } from 'vitest';
import { gatewayActions, canCheckGateway } from './gateway-actions';

it('shows an independent check for any configured Gateway, regardless of runtime mode or REST status', () => {
  expect(canCheckGateway('http://gateway:8083')).toBe(true);
  for (const address of [undefined, '', '   ']) expect(canCheckGateway(address)).toBe(false);
});

describe('Gateway 操作', () => {
  it('仅未配置时启动，其他状态先检查，不能误重启', () => {
    expect(gatewayActions('RUNNING', 'NOT_CONFIGURED')).toMatchObject({ visible: true, primary: 'start', label: '启动 SQL Gateway', canFillMissing: false });
    for (const status of ['STARTING', 'RUNNING', 'UNREACHABLE', undefined]) {
      expect(gatewayActions('RUNNING', status)).toMatchObject({ primary: 'check', label: '检查 SQL Gateway' });
    }
  });
  it('异常才提供补齐入口；非运行中 Session 隐藏 Gateway 操作', () => {
    expect(gatewayActions('RUNNING', 'UNREACHABLE').canFillMissing).toBe(true);
    for (const status of ['STOPPED', 'STOPPING', 'STARTING', 'UNREACHABLE', undefined]) {
      expect(gatewayActions(status, 'UNREACHABLE')).toMatchObject({ visible: false, canFillMissing: false });
    }
  });
  it('关闭后可独立启动，运行或启动失败时可独立关闭', () => {
    expect(gatewayActions('RUNNING', 'STOPPED')).toMatchObject({ primary: 'start', canStop: false });
    for (const gatewayStatus of ['RUNNING', 'STARTING', 'UNREACHABLE']) {
      expect(gatewayActions('RUNNING', gatewayStatus).canStop).toBe(true);
    }
    expect(gatewayActions('RUNNING', 'STOPPING').canStop).toBe(false);
    expect(gatewayActions('STOPPING', 'RUNNING').canStop).toBe(false);
  });
});
