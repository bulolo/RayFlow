export function canCheckGateway(address?: string) {
  return Boolean(address?.trim());
}

export function gatewayActions(status?: string, gatewayStatus?: string) {
  return {
    visible: status === 'RUNNING',
    primary: gatewayStatus === 'NOT_CONFIGURED' || gatewayStatus === 'STOPPED' ? 'start' as const : 'check' as const,
    label: gatewayStatus === 'NOT_CONFIGURED' || gatewayStatus === 'STOPPED' ? '启动 SQL Gateway' : '检查 SQL Gateway',
    canFillMissing: status === 'RUNNING' && gatewayStatus === 'UNREACHABLE',
    canStop: ['RUNNING', 'STARTING', 'UNREACHABLE'].includes(status ?? '')
      && ['RUNNING', 'STARTING', 'UNREACHABLE'].includes(gatewayStatus ?? ''),
  };
}
