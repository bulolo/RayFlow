'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';
import { exportFlinkRuntimeKubeConfig, type FlinkRuntimeResponse } from '@/shared/api';
import { downloadBlob } from '@/shared/browser/download';
import { useTenantStore } from '@/stores/tenant-store';
import { exportRuntime } from '../lib/runtime-transfer';

interface FlinkRuntimeExportModalProps {
  runtime: FlinkRuntimeResponse;
  canManage: boolean;
  onClose: () => void;
}

export function FlinkRuntimeExportModal({ runtime, canManage, onClose }: FlinkRuntimeExportModalProps) {
  const [includePodTemplate, setIncludePodTemplate] = useState(false);
  const [includeKubeConfig, setIncludeKubeConfig] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const canIncludeKubeConfig = runtime.clusterType === 'kubernetes' && runtime.clusterScope !== 'PLATFORM';

  async function handleExport() {
    if (!canManage || exportInFlight.current) return;
    exportInFlight.current = true;
    const tenantAtStart = useTenantStore.getState().selectedTenantSlug;
    setExporting(true);
    try {
      const credentials =
        includeKubeConfig && canIncludeKubeConfig && runtime.id
          ? await exportFlinkRuntimeKubeConfig(runtime.id)
          : undefined;
      if (!mounted.current || useTenantStore.getState().selectedTenantSlug !== tenantAtStart) return;
      if (includeKubeConfig && !credentials?.kubeConfigRef?.trim()) {
        toast.info('此运行时未保存 Kube Config，导出文件不包含服务器默认凭据');
      }
      const contents = exportRuntime(runtime, includePodTemplate, credentials?.kubeConfigRef);
      const fileName = `rayflow-runtime-${(runtime.clusterName || 'config').replace(/[^\p{L}\p{N}._-]/gu, '_')}.json`;
      downloadBlob(new Blob([contents], { type: 'application/json;charset=utf-8' }), fileName);
      onClose();
    } catch (error) {
      toast.error(getErrorMessage(error, '导出配置失败'));
    } finally {
      exportInFlight.current = false;
      if (mounted.current) setExporting(false);
    }
  }

  return (
    <Modal
      open
      title="导出 Flink 运行时配置"
      submitLabel="下载 JSON"
      disabled={exporting}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSubmit={handleExport}
    >
      <div className="space-y-3 text-sm text-muted-foreground">
        <p>导出「{runtime.clusterName}」的配置，不含运行状态、租户及 Kubernetes 自动发现地址。</p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includePodTemplate}
            disabled={exporting}
            onChange={(event) => setIncludePodTemplate(event.target.checked)}
          />
          包含 Pod Template
        </label>
        {canIncludeKubeConfig && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeKubeConfig}
              disabled={exporting}
              onChange={(event) => setIncludeKubeConfig(event.target.checked)}
            />
            包含 Kube Config（可能含访问凭据）
          </label>
        )}
        {includeKubeConfig && (
          <p className="text-amber-700">
            将导出已保存的 Kube Config
            明文，请妥善保管。若保存的是文件路径，仅导出路径；未保存时不读取服务器默认凭据。
          </p>
        )}
        <p>
          Pod Template、描述、镜像及存储路径可能包含自定义敏感信息；请检查文件后再分享。目标环境需要另行准备
          PVC、Secret 和连接凭据。
        </p>
      </div>
    </Modal>
  );
}
