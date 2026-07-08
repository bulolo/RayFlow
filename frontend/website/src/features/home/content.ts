import { siteConfig } from '@/config/site';

export interface FeatureCardContent {
  icon: string;
  title: string;
  description: string;
}

export interface PricingPlan {
  title: string;
  description: string;
  price: string;
  priceSuffix: string;
  features: string[];
  ctaLabel: string;
  ctaHref?: string;
  ctaAction?: 'scrollToForm';
  highlighted?: boolean;
}

export interface FooterLinkGroup {
  title: string;
  links: Array<{
    label: string;
    href: string;
    external?: boolean;
  }>;
}

export const navLinks = [
  { label: '产品特性', href: '#features' },
  { label: '部署方案', href: '#pricing' },
  { label: '预约演示', href: '#contact-demo', action: 'scrollToForm' as const },
  { label: '文档', href: siteConfig.docsUrl },
];

export const featureCards: FeatureCardContent[] = [
  {
    icon: 'Flink',
    title: 'Flink 作业一站式编排',
    description:
      '支持 SQL 与 JAR 作业向导式提交。对作业运行状态、多版本 Savepoint 物理快照生命周期进行自动化追溯与调度。',
  },
  {
    icon: 'Lake',
    title: '统一流湖仓一体入口',
    description:
      '极速接入 Apache Fluss 实时流通道以及 Apache Paimon 数据湖，打通流处理与冷存储协同链路。',
  },
  {
    icon: 'K8s',
    title: '多集群调度与物理隔离',
    description:
      '对接 Kubernetes、YARN 与 Local 混合资源集群，提供租户级隔离、统一编排与稳定交付能力。',
  },
];

export const pricingPlans: PricingPlan[] = [
  {
    title: '开源社区版',
    description: '适合极客及中小型开发团队，完全自主掌控与流计算探索。',
    price: '$0',
    priceSuffix: '/ 永久免费',
    features: [
      '核心 Flink 作业状态编排',
      'Savepoint 手动/自动创建',
      'Fluss & Paimon 目录挂载',
      'Apache 2.0 自由协议',
      '社区论坛与技术文档支持',
    ],
    ctaLabel: 'GitHub 源码获取',
    ctaHref: siteConfig.repositoryUrl,
  },
  {
    title: '企业私有部署版',
    description: '完全单租户隔离，定制 VPC 部署，满足金融级合规与高数据安全要求。',
    price: '定制',
    priceSuffix: '/ 提供尊享支持',
    features: [
      '物理隔离的专用部署节点',
      'VPC 专有网络安全域隔离',
      '多租户细粒度 RBAC 权限与操作审计',
      '支持数据湖私有灾备与全量离线归档',
      '7x24 小时企业级技术支持',
    ],
    ctaLabel: '预约专属演示',
    ctaAction: 'scrollToForm',
    highlighted: true,
  },
];

export const footerLinkGroups: FooterLinkGroup[] = [
  {
    title: '产品介绍',
    links: [
      { label: '核心特性', href: '#features' },
      { label: '方案与对比', href: '#pricing' },
      { label: '管理控制台', href: siteConfig.adminBaseUrl },
    ],
  },
  {
    title: '开发资源',
    links: [
      { label: '产品文档', href: siteConfig.docsUrl },
      { label: 'GitHub 源码', href: siteConfig.repositoryUrl, external: true },
      { label: 'Apache Flink', href: 'https://flink.apache.org', external: true },
    ],
  },
  {
    title: '法律合规',
    links: [
      { label: '服务条款', href: '#' },
      { label: '隐私政策', href: '#' },
      { label: 'Apache 2.0 协议', href: '#' },
    ],
  },
];
