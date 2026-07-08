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
  { label: '核心特性', href: '#features' },
  { label: '湖仓编排', href: '#lakehouse-pipeline' },
  { label: '控制台预览', href: '#dashboard-sandbox' },
  { label: '依赖装配', href: '#cli-simulation' },
  { label: '部署选择', href: '#pricing' },
  { label: '文档', href: siteConfig.docsUrl, external: true },
];

export const bentoFeatures: BentoFeature[] = [
  {
    id: 'editor',
    size: 'large',
    tag: 'SQL/JAR IDE',
    title: '流批一体 SQL 与 JAR 任务 IDE',
    description: '集成变量替换 `${var}` 引擎，支持语法校验、DDL 联想、代码智能格式化、多版本 Savepoint 快照管理。一键直达 Flink 原生 UI 进行高级诊断。',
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
    description: '统一接入 StarRocks 实时数据源。提供数据库表 Schema 详情、分区冷热状态监控、即席 SQL 命令执行窗口以及物化视图状态大盘。',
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
    description: '`make setup-flink-paimon` 交互式命令，自动匹配 Flink 2.x 与 Paimon 1.x 矩阵，拉取 CDC/Kafka/JDBC/FileSystem 等运行 jar 包。',
    category: 'platform',
  },
  {
    id: 'engineering',
    size: 'medium',
    tag: 'DevOps Specs',
    title: 'Flyway 升级与 OpenAPI TS SDK',
    description: '生产级工程规范。Flyway 管理数据库 Schema 结构演进；后端 OpenAPI 直连前端 TS SDK，告警消息飞书/钉钉多端路由通知。',
    category: 'platform',
  },
];

export const pricingPlans: PricingPlan[] = [
  {
    title: '开源社区版',
    subtitle: '适合技术极客、研究学习及中小型流计算探索团队',
    price: '¥0',
    period: '永久免费 / Apache 2.0 协议',
    ctaLabel: '获取 GitHub 开源源码',
    ctaHref: siteConfig.repositoryUrl,
    features: [
      { text: 'Flink SQL/JAR 作业生命周期托管', available: true },
      { text: 'Paimon 目录元数据与文件树浏览', available: true },
      { text: 'StarRocks 库表检索与数据预览', available: true },
      { text: '`make setup-flink-paimon` 快速装配命令', available: true },
      { text: 'Flyway 数据库演进版本控制', available: true },
      { text: '多租户与 DAG 工作流调度引擎', available: false },
      { text: '专属流计算架构师 7x24 SLA 技术支持', available: false },
    ],
  },
  {
    title: '企业私有部署版',
    subtitle: '面向对多租户安全、隔离要求较高的大中型金融与科技机构',
    price: '定制授权',
    period: '提供全栈级尊享服务保障',
    ctaLabel: '预约架构专家专属演示',
    ctaAction: 'scrollToForm',
    highlighted: true,
    features: [
      { text: '物理隔离的专用部署节点与 VPC 专有网络安全域', available: true },
      { text: '多租户细粒度 RBAC 权限隔离与全局操作审计流', available: true },
      { text: '可视化 DAG 工作流异步高并发调度核心引擎', available: true },
      { text: '湖仓私有灾备与离线历史数据全自动冷热归档', available: true },
      { text: '定制化接口二次开发支持，无缝打通内部 OA 系统', available: true },
      { text: '专属架构师团队 7x24 小时高等级 SLA 技术支持', available: true },
      { text: '提供全量生产级环境搭建与灾备演练白皮书', available: true },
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
