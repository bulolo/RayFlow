# 数据库迁移规范

> 完整且权威的命名、分支、发布前后处理规则，见
> [`backend/rayflow-server/src/main/resources/db/migration/README.md`](../backend/rayflow-server/src/main/resources/db/migration/README.md)。
> 本文只说明项目级边界，不重复维护具体规则。

## 目标

RayFlow 的数据库结构变更统一通过 Flyway 管理，避免手工 SQL、开发数据脚本和部署编排同时维护表结构，导致环境漂移。

## 唯一结构来源

- 所有表结构、索引、约束、列变更必须放在 `backend/rayflow-server/src/main/resources/db/migration`
- `scripts/setup-dev.sql` 只允许维护本地开发数据
- `scripts/setup-prod.sql` 只允许维护生产必要的幂等基础数据，不允许包含演示数据
- `scripts/init-db.sql` 已废弃，不再承载任何可执行 DDL

## 文件命名

- 版本迁移：`V<版本号>__changes.sql`
- 重复迁移：`R__<描述>.sql`
- 版本分支采用语义化版本号，例如 `1.2.3`
- 对应版本迁移示例：`V1.2.3__changes.sql`
- 每个发布分支只新增并维护一个与分支同版本的迁移文件；目录中仍须保留所有历史迁移

## 初始基线

- 项目初始结构位于 `V1.0.0__init_schema.sql`
- 该文件是全新环境的唯一初始化脚本，包含当前版本需要的所有表、索引和约束
- 项目正式发布后，已发布 migration 禁止回写，只允许新增后续版本文件

## 分支约定

- 在版本分支上创建迁移，例如 `0.0.4`
- 当前版本分支内新增的结构变更统一追加到同版本的 `__changes.sql`
- 已发布 migration 禁止回写，只允许新增后续版本文件

## 编写原则

- 一个发布版本只维护一个 `V<版本号>__changes.sql`
- 大表变更、长事务、批量数据修复需要单独评估锁影响
- 结构变更和开发数据初始化分离
- 禁止把 schema 变更塞回 `setup-dev.sql`

## 常用命令

```bash
make migration-new
make migration-verify
make setup-dev
make setup-prod
```

## 校验项

`make migration-verify` 会检查：

- `scripts/init-db.sql` 不包含可执行 DDL
- `scripts/setup-dev.sql` 不包含 DDL
- `scripts/setup-prod.sql` 不包含 DDL
- migration 文件命名是否合法
- migration version 是否重复
- 当前发布分支是否只修改同版本的 `V<版本>__changes.sql`
- 是否误删或重命名历史迁移
