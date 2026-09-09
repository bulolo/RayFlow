-- Existing templates remain SQL; published table/API names are retained.
ALTER TABLE rf_flink_job_template
    ADD COLUMN job_type VARCHAR(16) NOT NULL DEFAULT 'SQL'
    CHECK (job_type IN ('SQL', 'SHELL'));

DROP INDEX uk_flink_job_template_category_name;
CREATE UNIQUE INDEX uk_job_template_type_category_name
    ON rf_flink_job_template(job_type, template_category, template_name)
    WHERE deleted = 0;

INSERT INTO rf_flink_job_template
    (template_name, template_category, job_type, description, content, sort_order, status)
VALUES ('服务器基本信息', 'Shell 入门', 'SHELL', '只读查看主机、当前用户和工作目录，不修改服务器数据。',
    E'#!/usr/bin/env bash\nset -euo pipefail\n\nhostname\nwhoami\npwd\ndate\n', 100, 'ACTIVE'),
    ('磁盘与挂载检查', 'Shell 运维巡检', 'SHELL', '查看文件系统容量、inode 使用率和挂载情况；不扫描目录、不删除文件。',
    E'#!/usr/bin/env bash\nset -euo pipefail\n\nprintf "磁盘空间\\n"\ndf -h\nprintf "\\ninode 使用率\\n"\ndf -i\nprintf "\\n挂载信息\\n"\nif command -v findmnt >/dev/null 2>&1; then\n  findmnt\nelse\n  mount\nfi\n', 110, 'ACTIVE'),
    ('CPU 内存与进程检查', 'Shell 运维巡检', 'SHELL', 'Linux 只读巡检：查看负载、内存和资源占用最高的进程，不输出进程命令行参数。',
    E'#!/usr/bin/env bash\nset -euo pipefail\n\nuptime\nprintf "\\n内存使用\\n"\nfree -h\nprintf "\\nCPU 占用最高的进程\\n"\nps -eo pid,comm,pcpu,pmem --sort=-pcpu | sed -n "1,16p"\nprintf "\\n内存占用最高的进程\\n"\nps -eo pid,comm,pcpu,pmem --sort=-pmem | sed -n "1,16p"\n', 120, 'ACTIVE'),
    ('监听端口检查', 'Shell 运维巡检', 'SHELL', '查看 Linux TCP/UDP 监听端口，需要 ss 命令；不修改防火墙或网络配置。',
    E'#!/usr/bin/env bash\nset -euo pipefail\n\nif ! command -v ss >/dev/null 2>&1; then\n  printf "缺少 ss 命令，请先由管理员安装 iproute2。\\n" >&2\n  exit 1\nfi\nss -lntu\n', 130, 'ACTIVE'),
    ('Docker 容器状态检查', 'Shell 运维巡检', 'SHELL', '列出容器状态和一次性资源统计，需要 Docker CLI 及访问权限；不清理或重启容器。',
    E'#!/usr/bin/env bash\nset -euo pipefail\n\nif ! command -v docker >/dev/null 2>&1; then\n  printf "缺少 Docker CLI，请检查目标服务器。\\n" >&2\n  exit 1\nfi\ndocker ps -a --format "table {{.Names}}\\t{{.Image}}\\t{{.Status}}"\nprintf "\\n运行中容器资源使用\\n"\ndocker stats --no-stream --format "table {{.Name}}\\t{{.CPUPerc}}\\t{{.MemUsage}}"\n', 140, 'ACTIVE');

-- Workspace defaults for SQL debug previews.
ALTER TABLE rf_tenant
    ADD COLUMN preview_parallelism INTEGER NOT NULL DEFAULT 1 CHECK (preview_parallelism BETWEEN 1 AND 1024),
    ADD COLUMN preview_timeout_seconds INTEGER NOT NULL DEFAULT 60 CHECK (preview_timeout_seconds BETWEEN 1 AND 1800);
