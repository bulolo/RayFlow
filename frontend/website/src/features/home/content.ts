import { siteConfig } from '@/config/site';

export interface BentoFeature {
  id: string;
  size: 'large' | 'medium' | 'small';
  tag: string;
  title: string;
  description: string;
  category: 'devops' | 'lakehouse' | 'scheduler' | 'platform';
}

export interface PricingFeature {
  text: string;
  available: boolean;
}

export interface PricingPlan {
  title: string;
  subtitle: string;
  price: string;
  period: string;
  features: PricingFeature[];
  ctaLabel: string;
  ctaAction?: 'scrollToForm';
  ctaHref?: string;
  highlighted?: boolean;
}

export interface FooterLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface FooterGroup {
  title: string;
  links: FooterLink[];
}

export const navLinks = [
  { label: '特性', href: '#features' },
  { label: '湖仓', href: '#lakehouse-pipeline' },
  { label: '控制台', href: '#dashboard-sandbox' },
  { label: '部署', href: '#pricing' },
];

export const bentoFeatures: BentoFeature[] = [
  {
    id: 'editor',
    size: 'large',
    tag: 'SQL/JAR IDE',
    title: '流批一体 SQL 与 JAR 任务 IDE',
    description: '集成变量替换 `${var}` 引擎，支持语法校验、代码格式化、运行版本管理与 Savepoint 快照操作。一键直达 Flink 原生 UI 进行高级诊断。',
    category: 'devops',
  },
  {
    id: 'paimon',
    size: 'medium',
    tag: 'Lakehouse Explorer',
    title: 'Apache Paimon 湖仓元数据浏览',
    description: '免 SQL 可视化探针。缓存层加速读取 Catalog 结构，深度浏览 Database、Table、Schema，快照历史 (Snapshots) 及 Manifest 物理文件与数据内容。',
    category: 'lakehouse',
  },
  {
    id: 'starrocks',
    size: 'medium',
    tag: 'OLAP Analyzer',
    title: 'StarRocks 库表与即席分析',
    description: '统一接入 StarRocks 实时数据源。提供数据库表 Schema 详情、分区信息查看、即席 SQL 命令执行窗口以及数据预览能力。',
    category: 'lakehouse',
  },
  {
    id: 'scheduler',
    size: 'large',
    tag: 'DAG Workflow',
    title: '工作流 DAG 依赖关系调度引擎',
    description: '专为 Flink 任务设计的调度层。将流/批计算按 DAG 串行/并行级联依赖，上游任务生命周期结束触发下游推进。支持节点运行日志追踪与操作审计。',
    category: 'scheduler',
  },
  {
    id: 'dependency',
    size: 'medium',
    tag: 'Dev Tools',
    title: 'Flink/Paimon 依赖矩阵极速装配',
    description: '`make setup-flink-paimon` 交互式命令，按项目默认矩阵拉取 Flink 2.2.1、Paimon 1.4.2、CDC/Kafka/JDBC/FileSystem 等运行 jar 包。',
    category: 'platform',
  },
  {
    id: 'engineering',
    size: 'medium',
    tag: 'DevOps Specs',
    title: 'Flyway 升级与 OpenAPI TS SDK',
    description: '生产级工程规范。Flyway 管理数据库 Schema 结构演进；后端 OpenAPI 直连前端 TS SDK，告警消息支持站内、Webhook、钉钉等通道。',
    category: 'platform',
  },
];

export const pricingPlans: PricingPlan[] = [
  {
    title: '开源社区版',
    subtitle: '适合技术极客、研究学习及中小型流计算探索团队',
    price: '¥0',
    period: '永久免费 / RayFlow License（基于 Apache 2.0）',
    ctaLabel: '获取 GitHub 开源源码',
    ctaHref: siteConfig.repositoryUrl,
    features: [
      { text: 'Flink SQL/JAR 作业生命周期托管', available: true },
      { text: 'Paimon 目录元数据与文件树浏览', available: true },
      { text: 'StarRocks 库表检索与数据预览', available: true },
      { text: '`make setup-flink-paimon` 快速装配命令', available: true },
      { text: 'Flyway 数据库演进版本控制', available: true },
      { text: '平台级多租户管理与 DAG 工作流调度', available: false },
      { text: '社区 Issue 与文档支持', available: true },
    ],
  },
  {
    title: '企业私有部署版',
    subtitle: '面向需要私有化部署、权限治理和内部系统集成的团队',
    price: '定制授权',
    period: '按部署和集成范围评估',
    ctaLabel: '预约架构专家专属演示',
    ctaAction: 'scrollToForm',
    highlighted: true,
    features: [
      { text: '私有网络或内网环境部署方案设计', available: true },
      { text: '多租户细粒度 RBAC 权限隔离与操作审计配置', available: true },
      { text: 'DAG 工作流编排、定时触发与执行审计', available: true },
      { text: 'DAG 工作流、资源中心与告警通道定制集成', available: true },
      { text: 'Paimon、StarRocks、Flink 运行环境适配支持', available: true },
      { text: '内部 OA、通知网关、权限系统等接口二次开发', available: true },
      { text: '按项目约定提供响应支持与上线陪跑', available: true },
      { text: '提供部署文档、运维手册与演练建议', available: true },
    ],
  },
];

export const footerGroups: FooterGroup[] = [
  {
    title: '核心平台',
    links: [
      { label: '功能架构', href: '#features' },
      { label: '流湖数据链', href: '#lakehouse-pipeline' },
      { label: '在线演示', href: siteConfig.adminBaseUrl },
      { label: '系统配置中心', href: '#dashboard-sandbox' },
    ],
  },
  {
    title: '开发者生态',
    links: [
      { label: '文档中心', href: siteConfig.docsUrl },
      { label: 'GitHub 仓库', href: siteConfig.repositoryUrl, external: true },
      { label: '报告 Issues', href: siteConfig.repositoryUrl + '/issues', external: true },
      { label: 'Apache Flink', href: 'https://flink.apache.org', external: true },
    ],
  },
  {
    title: '商务与合作',
    links: [
      { label: '联系支持: support@bulolo.cn', href: 'mailto:support@bulolo.cn' },
      { label: '商务咨询: bulolo (微信)', href: '#' },
      { label: '服务条款', href: '#' },
      { label: '隐私政策', href: '#' },
    ],
  },
];
