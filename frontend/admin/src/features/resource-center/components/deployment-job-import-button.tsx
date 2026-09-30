'use client';

import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { deploymentJobFileLimit } from '../lib/deployment-job-transfer';

export function DeploymentJobImportButton({ disabled, onImport }: {
  disabled?: boolean;
  onImport: (contents: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const [reading, setReading] = useState(false);
  useEffect(() => () => { sequence.current += 1; }, []);

  return <>
    <input ref={input} type="file" accept=".json,application/json" className="hidden" aria-label="导入部署作业 JSON" disabled={disabled || reading}
      onChange={async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const request = ++sequence.current;
        setReading(true);
        try {
          if (file.size > deploymentJobFileLimit) throw new Error('导入文件不能超过 5 MB');
          const contents = await file.text();
          if (request === sequence.current) onImport(contents);
        } catch (error) {
          if (request === sequence.current) toast.error(getErrorMessage(error, '导入部署作业失败'));
        } finally {
          if (request === sequence.current) setReading(false);
        }
      }} />
    <Button size="sm" disabled={disabled || reading} onClick={() => input.current?.click()}>
      <Upload className="mr-1 h-3.5 w-3.5" />{reading ? '读取中…' : '导入作业'}
    </Button>
  </>;
}
