'use client';

import { Database, Loader2, Save, Unplug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  deleteStreamParkMigrationSource,
  getStreamParkMigrationSource,
  saveStreamParkMigrationSource,
  testStreamParkMigrationSource,
  type StreamParkMigrationSourceRequest,
} from '@/shared/api';
import { Button, ConfirmModal, Field, Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';

const EMPTY_SOURCE: StreamParkMigrationSourceRequest = {
  host: '',
  port: 3306,
  databaseName: 'streampark',
  username: '',
  password: '',
};

export function StreamParkMigrationConfigModal({
  open,
  onOpenChange,
  workspaceKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKey?: string | null;
}) {
  const [source, setSource] = useState<StreamParkMigrationSourceRequest>(EMPTY_SOURCE);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState<'load' | 'save' | 'clear' | null>(null);
  const [clearConfirmationOpen, setClearConfirmationOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setBusy('load');
      setSource(EMPTY_SOURCE);
      setConfigured(false);
      setClearConfirmationOpen(false);
      try {
        const value = await getStreamParkMigrationSource();
        if (!active) return;
        if (value) {
          setSource({
            host: value.host ?? '',
            port: value.port ?? 3306,
            databaseName: value.databaseName ?? 'streampark',
            username: value.username ?? '',
            password: '',
          });
          setConfigured(true);
        }
      } catch (error) {
        if (active) toast.error(getErrorMessage(error, '读取 StreamPark 来源失败'));
      } finally {
        if (active) setBusy(null);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, workspaceKey]);

  async function saveAndTest() {
    setBusy('save');
    let saved = false;
    try {
      await saveStreamParkMigrationSource(source);
      saved = true;
      setConfigured(true);
      setSource((current) => ({ ...current, password: '' }));
      const total = await testStreamParkMigrationSource();
      toast.success(`来源配置已保存，连接成功，共读取到 ${total} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, saved ? '配置已保存，但连接测试失败' : '保存 StreamPark 来源失败'));
    } finally {
      setBusy(null);
    }
  }

  async function clearSource() {
    setBusy('clear');
    try {
      await deleteStreamParkMigrationSource();
      setSource(EMPTY_SOURCE);
      setConfigured(false);
      setClearConfirmationOpen(false);
      toast.success('已清空 StreamPark 数据库来源');
    } catch (error) {
      toast.error(getErrorMessage(error, '清空 StreamPark 来源失败'));
    } finally {
      setBusy(null);
    }
  }

  const savingDisabled = Boolean(busy)
    || !source.host.trim()
    || !source.databaseName.trim()
    || !source.username.trim()
    || !Number.isInteger(source.port)
    || source.port < 1
    || source.port > 65535
    || (!configured && !source.password?.trim());

  return <>
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setClearConfirmationOpen(false);
        onOpenChange(nextOpen);
      }}
      title="StreamPark 迁移配置"
      description="维护当前工作空间的 StreamPark MySQL 来源，用于作业迁移。"
      size="wide"
      showSubmit={false}
      cancelLabel="关闭"
    >
      <section className="rounded-xl border border-border bg-slate-50 p-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold"><Database className="h-4 w-4 text-primary" />数据库来源</h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">地址只填写后端容器可访问的 Host 或域名，不填写 jdbc:mysql:// 路径。</p>
          </div>
          {busy === 'load'
            ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            : <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${configured ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>{configured ? '已配置' : '未配置'}</span>}
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2"><Field label="Host / 域名" required value={source.host} placeholder="host.docker.internal" onChange={(event) => setSource({ ...source, host: event.target.value })} /></div>
          <Field label="端口" required type="number" min={1} max={65535} value={source.port} onChange={(event) => setSource({ ...source, port: Number(event.target.value) })} />
          <Field label="数据库" required value={source.databaseName} onChange={(event) => setSource({ ...source, databaseName: event.target.value })} />
          <Field label="用户名" required value={source.username} onChange={(event) => setSource({ ...source, username: event.target.value })} />
          <div className="lg:col-span-2"><Field label="密码" required={!configured} type="password" autoComplete="new-password" value={source.password ?? ''} placeholder={configured ? '留空表示不修改' : '请输入数据库密码'} onChange={(event) => setSource({ ...source, password: event.target.value })} /></div>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {configured ? <Button variant="ghost" className="text-rose-600" disabled={Boolean(busy)} onClick={() => setClearConfirmationOpen(true)}><Unplug className="h-4 w-4" />清空配置</Button> : null}
          <Button variant="primary" disabled={savingDisabled} onClick={() => void saveAndTest()}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}保存并测试</Button>
        </div>
      </section>
    </Modal>
    <ConfirmModal
      open={open && clearConfirmationOpen}
      title="清空 StreamPark 来源"
      confirmLabel="确认清空"
      description="确定清空当前工作空间的 StreamPark 数据库来源吗？"
      tone="danger"
      loading={busy === 'clear'}
      onClose={() => setClearConfirmationOpen(false)}
      onConfirm={clearSource}
    />
  </>;
}
