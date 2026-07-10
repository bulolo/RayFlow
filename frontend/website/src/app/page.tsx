'use client';

import Image from 'next/image';
import type { ComponentType, FormEvent, MouseEvent } from 'react';
import { useState, useEffect } from 'react';
import {
  Sparkles,
  Terminal as CliIcon,
  Database,
  Layers,
  GitBranch,
  Shield,
  Check,
  ExternalLink,
  ChevronRight,
  ArrowRight,
  Monitor,
  Settings,
  Activity,
  Server,
  Code,
  Github,
  Globe,
  X,
  BookOpen,
  Cpu
} from 'lucide-react';

import { siteConfig } from '@/config/site';
import {
  bentoFeatures,
  footerGroups,
  navLinks,
  pricingPlans,
} from '@/features/home/content';

// Lucide icon mapper
type IconComponent = ComponentType<{ className?: string; size?: number }>;

const iconMap: Record<string, IconComponent> = {
  Sparkles,
  Terminal: CliIcon,
  Database,
  Layers,
  GitBranch,
  Shield,
};

// Tabs configuration for Interactive Screenshot Preview
interface DashboardTab {
  id: string;
  label: string;
  screenshot: string;
  url: string;
  icon: IconComponent;
  caption: string;
  highlights: string[];
}

const dashboardTabs: DashboardTab[] = [
  {
    id: 'overview',
    label: '控制台看板',
    screenshot: '/screenshots/8.png',
    url: 'http://localhost:8080/overview',
    icon: Monitor,
    caption: '一站式汇总作业运行状态、集群资源水位以及近期的工作流调度实例。',
    highlights: ['作业状态分布仪表盘', 'CPU/内存健康状态雷达', '近期调度链路追踪'],
  },
  {
    id: 'editor',
    label: 'SQL/JAR 开发',
    screenshot: '/screenshots/1.png',
    url: 'http://localhost:8080/development?view=develop',
    icon: Code,
    caption: '沉浸式 Flink SQL 调试编辑器。支持全局变量联想、一键 SQL 校验、格式化及物理 Savepoint。',
    highlights: ['Flink SQL 实时格式化', '多版本依赖/JAR 包绑定', '物理状态快照 Savepoint'],
  },
  {
    id: 'ops',
    label: '运维大盘',
    screenshot: '/screenshots/2.png',
    url: 'http://localhost:8080/development?view=ops',
    icon: Activity,
    caption: '批流一体作业生命周期托管，支持状态自动拉取及原生 Flink UI 直连。',
    highlights: ['状态智能轮询同步', '批流一体类型标记', '原生 Flink Web UI 直连'],
  },
  {
    id: 'paimon',
    label: 'Paimon 湖仓浏览',
    screenshot: '/screenshots/4.png',
    url: 'http://localhost:8080/resources/paimon',
    icon: Database,
    caption: '免 SQL 可视化探照。直观展开 Catalog 元数据、查看快照 (Snapshots)、Manifest 文件及具体数据。',
    highlights: ['Catalog 挂载与分层结构', '快照及文件索引物理分析', '数据内容秒级检索'],
  },
  {
    id: 'starrocks',
    label: 'StarRocks 浏览',
    screenshot: '/screenshots/6.png',
    url: 'http://localhost:8080/resources/starrocks',
    icon: Layers,
    caption: 'StarRocks 实时数仓浏览。查看表 Schema 结构、分区冷热状态以及即席查询调试。',
    highlights: ['分区状态透视', '即席 SQL 命令执行窗口', '物化视图健康检查'],
  },
  {
    id: 'scheduler',
    label: 'DAG 工作流',
    screenshot: '/screenshots/5.png',
    url: 'http://localhost:8080/scheduler',
    icon: GitBranch,
    caption: '专为 Flink 任务构建 of DAG 任务调度层。按依赖异步串行调度，具备执行记录与审计。',
    highlights: ['DAG 工作流有向无环图', '节点执行日志抓取', '错误回溯与状态审计'],
  },
  {
    id: 'resources',
    label: '资源中心',
    screenshot: '/screenshots/3.png',
    url: 'http://localhost:8080/resources',
    icon: Server,
    caption: '集中托管 Flink 运行时、Paimon Catalog、StarRocks 实例、JAR 资源等核心外部资产。',
    highlights: ['Flink 运行时热插拔', '外部 JAR 资源统一同步', '连接池连通性一键测试'],
  },
  {
    id: 'settings',
    label: '配置与多租户',
    screenshot: '/screenshots/7.png',
    url: 'http://localhost:8080/settings',
    icon: Settings,
    caption: '全局环境配置。支持多租户空间隔离、用户 RBAC 权限划分、大模型对接及多通道通知。',
    highlights: ['细粒度多租户 RBAC', '飞书/钉钉报警绑定', 'LLM 大模型服务商注册'],
  },
];

interface TechEcoItem {
  name: string;
  logo: string;
  version: string;
  category: string;
  description: string;
}

const techEcoItems: TechEcoItem[] = [
  { name: 'Apache Flink', logo: '/tech-logos/flink.png', version: 'v2.2.1', category: '计算引擎', description: '流批一体核心计算引擎，支持 SQL/JAR 任务提交、物理 Savepoint 与 Flink UI 直连。' },
  { name: 'Apache Paimon', logo: '/tech-logos/paimon-icon.svg', version: 'v1.4.2', category: '湖仓存储', description: '流式湖仓存储格式，支持 Catalog、表快照及数据文件免 SQL 可视化浏览与分析。' },
  { name: 'StarRocks', logo: '/tech-logos/starrocks-icon.svg', version: 'v3.x', category: '极速 OLAP', description: '极速极简实时 OLAP 数仓，支持表 Schema、分区查询、即席分析及物化视图透视。' },
  { name: 'Apache Fluss', logo: '/tech-logos/fluss-icon.svg', version: 'Incubating', category: '流存储通道', description: '流存储与事件管道底座，已实现集群连接绑定、元数据同步与 Topic 状态追踪。' },
  { name: 'Kubernetes', logo: '/tech-logos/kubernetes.svg', version: 'v1.28+', category: '资源调度与编排', description: '云原生资源管理底座，深度对接 K8s Application 任务提交、诊断事件与日志轮询。' },
];

export default function Home() {
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [name, setName] = useState('');
  const [plan, setPlan] = useState('企业私有部署版');

  // Interactive Tab State
  const [activeTab, setActiveTab] = useState<string>('overview');

  // Interactive Workbench Switch State
  const [workbenchTopic, setWorkbenchTopic] = useState<'orders' | 'logs'>('orders');

  // CLI simulator state
  const [cliStep, setCliStep] = useState(0);
  const cliSteps = [
    {
      cmd: 'make dev-init',
      output: [
        '✔ [System] Environment checked: Make ✔, Docker ✔, Node.js ✔, Java 17 ✔',
        '✔ [CLI] Pulling configure template backend/.env.example...',
        '✔ [CLI] Generated backend/.env containing development default values.',
        '🎉 Local configurations generated successfully. Target Flink Port: 8081',
      ],
    },
    {
      cmd: 'make setup-flink-paimon',
      output: [
        '➤ [CLI] Resolving version dependency matrix...',
        '➤ Target Matrix Line: Flink 2.2.1 ➔ Paimon 1.4.2 ➔ Flink CDC 3.5.0',
        '➤ Fetching remote Maven artifacts (retrying secondary mirrors)...',
        '✔ [CLI] Loaded paimon-flink-2.2-runtime-1.4.2.jar (42.1MB)',
        '✔ [CLI] Loaded flink-connector-kafka-5.0.0-2.2.jar (11.5MB)',
        '✔ Target libs compiled to deploy/docker/flink/custom-lib/rayflow.',
      ],
    },
    {
      cmd: 'make dev-up',
      output: [
        '🚀 [Compose] Booting local development containers in background...',
        '✔ Container rayflow_postgres  - Healthy (Database migration verified, Port: 5433)',
        '✔ Container rayflow_redis     - Healthy (State cache ready, Port: 6379)',
        '✔ Container rayflow_rustfs    - Healthy (Object storage ready, Port: 9001)',
        '✔ Container rayflow_flink     - Healthy (JobManager active, Port: 8081)',
        '✔ Container rayflow_admin     - Running (Admin Console loaded, Port: 8080)',
        '✔ Container rayflow_docs      - Running (Documentation hub online, Port: 8003)',
        '🎉 All services up! Please visit: http://localhost:8080',
      ],
    },
  ];

  // Auto-play CLI demo
  useEffect(() => {
    const timer = setInterval(() => {
      setCliStep((prev) => (prev + 1) % cliSteps.length);
    }, 7000);
    return () => clearInterval(timer);
  }, [cliSteps.length]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email || !name) {
      setSubmitError('请填写真实联系姓名与邮箱。');
      return;
    }

    setSubmitError('');
    const subject = `RayFlow 演示排期申请 - ${name}`;
    const body = [
      `姓名：${name}`,
      `企业：${company || '未填写'}`,
      `邮箱：${email}`,
      `咨询方案：${plan}`,
    ].join('\n');
    window.location.href = `mailto:support@bulolo.cn?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setFormSubmitted(true);
  };

  const handleScrollToForm = (
    event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>,
  ) => {
    event.preventDefault();
    document.getElementById('contact-demo')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="site-wrapper">
      {/* Soft hero grid and radial brand wash */}
      <div className="bg-grid-soft mask-fade hero-bg-grid" />
      <div className="brand-wash hero-brand-wash" />

      {/* Navbar Header (Glassmorphic) */}
      <header className="navbar">
        <div className="nav-brand">
          <div className="nav-logo-icon">R</div>
          <span>RayFlow</span>
        </div>
        <nav className="nav-links">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={'action' in link && link.action === 'scrollToForm' ? handleScrollToForm : undefined}
              className="nav-item"
              {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="nav-actions">
          <a
            href="https://docs.catwiki.cn"
            target="_blank"
            rel="noopener"
            className="btn-docs-nav"
          >
            <BookOpen size={16} />
            文档中心
          </a>
          <a href={siteConfig.adminBaseUrl} className="btn-primary-sm">
            在线演示
          </a>
        </div>
      </header>

      {/* Hero Section */}
      <section className="hero">
        <div className="hero-container">
          {/* Left: headline info */}
          <div className="hero-content">
            <div className="hero-badge-tag">
              <Sparkles size={16} className="bullet-icon" />
              下一代「流湖一体」与「湖仓一体」架构 v1.0.0
            </div>
            
            <h1 className="hero-title">
              下一代流湖一体的
              <span className="text-brand-gradient block-title">实时数据编排平台</span>
            </h1>
            
            <p className="hero-subtitle">
              面向未来的「湖仓一体」与「湖流一体」架构，RayFlow 提供开箱即用的 Flink SQL/JAR 作业托管、实时数据湖仓（Paimon & StarRocks）编排调度与元数据文件树交互式探针。
            </p>

            <div className="hero-actions">
              <a href={siteConfig.adminBaseUrl} className="btn-primary">
                免费体验演示
                <ArrowRight size={17} className="btn-icon" />
              </a>
              <a
                href={siteConfig.repositoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                <Github size={18} className="btn-icon" />
                GitHub 源码
              </a>
            </div>

            <div className="hero-bullets">
              <span className="bullet-item">
                <Database size={16} className="bullet-icon" />
                多 Catalog 元数据缓存
              </span>
              <span className="bullet-item">
                <Globe size={16} className="bullet-icon" />
                租户隔离操作审计
              </span>
              <span className="bullet-item">
                <Cpu size={16} className="bullet-icon" />
                零依赖 `make` 装配
              </span>
            </div>
          </div>

          {/* Right: offset stats cards */}
          <div className="hero-stats">
            <div className="stat-card">
              <div className="stat-val text-brand-gradient">0秒</div>
              <div className="stat-desc">
                Flink/Paimon 运行依赖交互式装配，全托管依赖隔离。
              </div>
            </div>
            
            <div className="stat-card featured">
              <div className="stat-val text-white">1站式</div>
              <div className="stat-desc text-white-50">
                开发 SQL/JAR、运维状态跟踪、DAG 串行调度及湖仓文件浏览器。
              </div>
            </div>

            <div className="stat-card offset">
              <div className="stat-val text-brand-gradient">100%</div>
              <div className="stat-desc">
                Flyway 数据库 Schema 版本管控，数据库结构变更安全升级。
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Lakehouse Sandbox Pipeline Workbench Mockup */}
      <section id="lakehouse-pipeline" className="section-wrapper section-divider-top bg-slate-50-50">
        <div className="section-header">
          <div className="section-pre">LAKEHOUSE WORKBENCH</div>
          <h2>一站式流湖仓一体化数据链</h2>
          <p>RayFlow 作为大脑，实时提报、装载并编排底层物理数据流向，将流处理源源不断地汇聚进入 cold/hot 混合湖仓中</p>
        </div>

        {/* Workbench Container Mockup (Clean, Light) */}
        <div className="workbench-mockup">
          {/* macOS header decoration */}
          <div className="workbench-header">
            <div className="header-dots">
              <span className="dot red" />
              <span className="dot yellow" />
              <span className="dot green" />
            </div>
            <div className="header-tabs">
              <button 
                onClick={() => setWorkbenchTopic('orders')} 
                className={`header-tab ${workbenchTopic === 'orders' ? 'active' : ''}`}
              >
                orders_to_paimon.sql
              </button>
              <button 
                onClick={() => setWorkbenchTopic('logs')} 
                className={`header-tab ${workbenchTopic === 'logs' ? 'active' : ''}`}
              >
                logs_to_starrocks.sql
              </button>
            </div>
            <div className="header-status">
              <span className="status-indicator active" />
              <span>Job Running</span>
            </div>
          </div>

          {/* Workbench Body */}
          <div className="workbench-body">
            <div className="workbench-grid">
              {/* Left Column: Flink SQL IDE */}
              <div className="code-panel">
                <div className="panel-title">
                  <span>SQL EDITOR</span>
                  <span className="panel-tag">Flink SQL 2.2</span>
                </div>
                <div className="code-text">
                  {workbenchTopic === 'orders' ? (
                    <>
                      <span className="c-comment">-- 映射 Paimon 湖仓结算表</span>{"\n"}
                      <span className="c-kw">CREATE TABLE</span> paimon_orders ({"\n"}
                      {"  "}order_id <span className="c-type">INT</span> PRIMARY KEY,{"\n"}
                      {"  "}amount <span className="c-type">DOUBLE</span>,{"\n"}
                      {"  "}dt <span className="c-type">STRING</span>{"\n"}
                      ) <span className="c-kw">WITH</span> ({"\n"}
                      {"  "}<span className="c-str">&apos;connector&apos;</span> = <span className="c-str">&apos;paimon&apos;</span>,{"\n"}
                      {"  "}<span className="c-str">&apos;path&apos;</span> = <span className="c-str">&apos;s3://trade/orders&apos;</span>{"\n"}
                      );{"\n"}{"\n"}
                      <span className="c-kw">INSERT INTO</span> paimon_orders{"\n"}
                      <span className="c-kw">SELECT</span> id, amount, dt <span className="c-kw">FROM</span> kafka_orders;
                    </>
                  ) : (
                    <>
                      <span className="c-comment">-- 写入 StarRocks 进行实时查询</span>{"\n"}
                      <span className="c-kw">CREATE TABLE</span> starrocks_logs ({"\n"}
                      {"  "}log_id <span className="c-type">BIGINT</span>,{"\n"}
                      {"  "}level <span className="c-type">STRING</span>,{"\n"}
                      {"  "}msg <span className="c-type">STRING</span>{"\n"}
                      ) <span className="c-kw">WITH</span> ({"\n"}
                      {"  "}<span className="c-str">&apos;connector&apos;</span> = <span className="c-str">&apos;starrocks&apos;</span>,{"\n"}
                      {"  "}<span className="c-str">&apos;jdbc-url&apos;</span> = <span className="c-str">&apos;jdbc:mysql://sr:9030&apos;</span>{"\n"}
                      );{"\n"}{"\n"}
                      <span className="c-kw">INSERT INTO</span> starrocks_logs{"\n"}
                      <span className="c-kw">SELECT</span> id, lvl, info <span className="c-kw">FROM</span> source_stream;
                    </>
                  )}
                </div>
              </div>

              {/* Center Column: Pipeline direction flow arrow */}
              <div className="flow-connector">
                <div className="flow-arrow-circle">
                  <ArrowRight size={20} className="arrow-icon" />
                </div>
              </div>

              {/* Right Column: Lakehouse Metadata & Sinks */}
              <div className="sink-panel">
                <div className="panel-title">
                  <span>METADATA EXPLORER</span>
                  <span className="panel-tag color-green">Sink Connected</span>
                </div>
                <div className="sink-body">
                  {workbenchTopic === 'orders' ? (
                    <div className="paimon-meta-tree">
                      <div className="meta-node root">
                        <Database size={15} className="meta-icon" />
                        <strong>trade_catalog (Paimon)</strong>
                      </div>
                      <div className="meta-node child">
                        <span className="tree-dot-line" />
                        📂 db_settle
                      </div>
                      <div className="meta-node leaf selected">
                        <span className="tree-dot-line" />
                        <span className="tree-dot-line sub" />
                        📊 paimon_orders
                      </div>
                      <div className="leaf-info-box">
                        <div className="info-item">
                          <span>物理存储路径:</span>
                          <strong>s3://trade/orders</strong>
                        </div>
                        <div className="info-item">
                          <span>当前快照版本:</span>
                          <span className="badge-blue">Snapshot #42</span>
                        </div>
                        <div className="info-item">
                          <span>Manifest 状态:</span>
                          <span className="badge-green">Verified ✔</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="starrocks-meta-tree">
                      <div className="meta-node root">
                        <Database size={15} className="meta-icon-purple" />
                        <strong>starrocks_olap (StarRocks)</strong>
                      </div>
                      <div className="meta-node child">
                        <span className="tree-dot-line" />
                        📂 raw_logs
                      </div>
                      <div className="meta-node leaf selected-purple">
                        <span className="tree-dot-line" />
                        <span className="tree-dot-line sub" />
                        📊 starrocks_logs
                      </div>
                      <div className="leaf-info-box">
                        <div className="info-item">
                          <span>表分区情况:</span>
                          <strong>p20260707, p20260708</strong>
                        </div>
                        <div className="info-item">
                          <span>数据倾斜度:</span>
                          <span className="badge-blue">Healthy (0.02)</span>
                        </div>
                        <div className="info-item">
                          <span>最新数据预览:</span>
                          <span className="text-purple-highlight">1001, INFO, &apos;Flink startup&apos;</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom row: Sync check JSON */}
            <div className="workbench-json-box">
              <div className="json-title">
                <Check size={16} className="json-check-icon" />
                <span>RayFlow Job Check Verification</span>
              </div>
              <pre className="json-text">{`{
  "jobId": "rayflow_job_5882",
  "engine": "Flink 2.2.1-Gateway",
  "status": "RUNNING",
  "sinkVerification": "COMPLETED",
  "errorCount": 0
}`}</pre>
            </div>
          </div>
        </div>
      </section>

      {/* Next-Gen Concepts Section */}
      <section id="next-gen-architecture" className="section-wrapper section-divider-top">
        <div className="section-header">
          <div className="section-pre">NEXT-GEN PARADIGM</div>
          <h2>引领下一代「流湖一体」与「湖仓一体」变革</h2>
          <p>打破传统 Kappa 架构的割裂壁垒，建立以流式数据湖为核心的统一计算与编排面</p>
        </div>

        <div className="concept-grid">
          <div className="concept-card">
            <div className="concept-badge-row">
              <span className="concept-badge-pill blue">流湖一体 / Stream-Lake</span>
            </div>
            <h3>流存储与湖存储物理融合</h3>
            <p>
              传统 Kappa 架构中 Kafka（消息流）与 Data Lake（文件湖）相互独立，造成存储冗余与元数据断层。
              RayFlow 拥抱下一代「流湖一体」理念（如 Fluss/Paimon 整合），让实时数据流和历史文件块在底层共享统一的主键索引与事务机制，大幅降低系统复杂度。
            </p>
            <div className="concept-footer">
              <span className="concept-metric">数据零拷贝</span>
              <span className="concept-metric">统一事务日志</span>
            </div>
          </div>

          <div className="concept-card">
            <div className="concept-badge-row">
              <span className="concept-badge-pill purple">湖仓一体 / Lakehouse</span>
            </div>
            <h3>批流同源与 ACID 事务保障</h3>
            <p>
              基于 Apache Paimon 开放湖仓格式与 Flink 计算底座，实现秒级高并发实时写入的同时，保障 ACID 事务隔离。
              RayFlow 深度编排快照 (Snapshot) 与元数据缓存，让分析师通过 StarRocks 极速 OLAP 引擎直查最新数据状态。
            </p>
            <div className="concept-footer">
              <span className="concept-metric">ACID 事务隔离</span>
              <span className="concept-metric">秒级即席查询</span>
            </div>
          </div>

          <div className="concept-card">
            <div className="concept-badge-row">
              <span className="concept-badge-pill cyan">统一数据链 / Data Fabric</span>
            </div>
            <h3>全链路元数据透视与智能编排</h3>
            <p>
              以往的大数据组件如同散落的黑盒，RayFlow 作为统一的大脑，直观透视从 Flink 实时计算任务到物理 Lakehouse 数据目录的流向拓扑。
              集成 DAG 有向无环图智能调度引擎，根据数据落盘的物理 Snapshot 变更自动触发下游任务链，实现真正意义上的流式驱动编排。
            </p>
            <div className="concept-footer">
              <span className="concept-metric">全链路拓扑追踪</span>
              <span className="concept-metric">事件触发式 DAG</span>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Feature cards grid */}
      <section id="features" className="section-wrapper section-divider-top">
        <div className="section-header">
          <div className="section-pre">PRODUCT FEATURES</div>
          <h2>核心技术优势</h2>
          <p>轻量、开箱即用，全面解决 Flink / Paimon 体系的运维与开发痛点</p>
        </div>

        <div className="features-grid">
          {bentoFeatures.map((feature) => {
            const IconComponent = iconMap[feature.tag === 'SQL/JAR IDE' ? 'Sparkles' : feature.tag === 'Lakehouse Explorer' ? 'Database' : feature.tag === 'OLAP Analyzer' ? 'Layers' : feature.tag === 'DAG Workflow' ? 'GitBranch' : feature.tag === 'Dev Tools' ? 'Terminal' : 'Shield'] || Sparkles;
            return (
              <div className="feature-card" key={feature.id}>
                <div className="feature-icon-wrapper">
                  <IconComponent size={22} className="feature-icon-svg" />
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* macOS screenshot Sandbox */}
      <section id="dashboard-sandbox" className="section-wrapper section-divider-top bg-slate-50-50">
        <div className="section-header">
          <div className="section-pre">CONSOLE WALKTHROUGH</div>
          <h2>一站式管理控制台预览</h2>
          <p>切换下方左侧的导航项，右侧即可流畅映射出 RayFlow 功能界面的实机截图与技术亮点</p>
        </div>

        <div className="dashboard-interactive-wrapper">
          {/* Left menus */}
          <div className="dashboard-tabs-list">
            {dashboardTabs.map((tab) => {
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`tab-btn-item ${activeTab === tab.id ? 'active' : ''}`}
                >
                  <TabIcon size={18} className="tab-btn-icon" />
                  <span className="tab-btn-text">{tab.label}</span>
                  <ChevronRight size={14} className="tab-btn-chevron" />
                </button>
              );
            })}
          </div>

          {/* Right viewport frame */}
          <div className="dashboard-viewport-panel">
            {dashboardTabs.map((tab) => (
              tab.id === activeTab && (
                <div className="tab-content-anim-wrapper" key={tab.id}>
                  {/* macOS Mockup window header */}
                  <div className="mockup-browser-header">
                    <div className="mockup-circles">
                      <span className="circle red" />
                      <span className="circle yellow" />
                      <span className="circle green" />
                    </div>
                    <div className="mockup-address-bar">
                      <span>{tab.url}</span>
                    </div>
                    <div className="mockup-browser-actions">
                      <a
                        href={siteConfig.adminBaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mockup-go-btn"
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>

                  {/* Browser Screen */}
                  <div className="mockup-browser-body">
                    <Image
                      src={tab.screenshot}
                      alt={tab.label}
                      width={3248}
                      height={1858}
                      sizes="(max-width: 960px) 100vw, 75vw"
                      className="mockup-screenshot-img"
                    />
                  </div>

                  {/* Captions */}
                  <div className="mockup-screenshot-info">
                    <h4>{tab.label}</h4>
                    <p>{tab.caption}</p>
                    <div className="screenshot-tag-row">
                      {tab.highlights.map((highlight) => (
                        <span key={highlight} className="screenshot-tag">
                          <Check size={12} className="tag-check" />
                          {highlight}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )
            ))}
          </div>
        </div>
      </section>

      {/* Ecosystem Logos Orbit Constellation & CLI terminal */}
      <section id="tech-stack" className="section-wrapper section-divider-top">
        <div className="section-header">
          <div className="section-pre">ECOSYSTEM INTEGRATION</div>
          <h2>基于主流流计算与湖仓底座</h2>
          <p>RayFlow 对接融合大数据前沿的计算与流湖仓标准，无缝兼容，拒绝技术选型断层</p>
        </div>

        <div className="tech-stack-grid">
          {techEcoItems.map((tech) => (
            <div className="tech-stack-card" key={tech.name}>
              <div className="tech-logo-container">
                <div className="tech-logo-frame">
                  <Image
                    src={tech.logo}
                    alt={tech.name}
                    fill
                    sizes="64px"
                    className="tech-logo-img"
                  />
                </div>
              </div>
              <div className="tech-card-content">
                <div className="tech-card-header">
                  <h3>{tech.name}</h3>
                  <span className="tech-version">{tech.version}</span>
                </div>
                <p>{tech.description}</p>
              </div>
            </div>
          ))}
        </div>

        {/* CLI simulator terminal */}
        <div id="cli-simulation" className="terminal-simulation-container section-divider-top" style={{ paddingTop: '60px' }}>
          <div className="terminal-window">
            <div className="terminal-header">
              <div className="terminal-buttons">
                <span className="dot dot-close" />
                <span className="dot dot-minimize" />
                <span className="dot dot-expand" />
              </div>
              <span className="terminal-title">junyao@rayflow-mac: ~/RayFlow (zsh)</span>
            </div>

            <div className="terminal-tabs">
              {cliSteps.map((step, idx) => (
                <button
                  key={step.cmd}
                  onClick={() => setCliStep(idx)}
                  className={`terminal-tab-btn ${cliStep === idx ? 'active' : ''}`}
                >
                  <CliIcon size={12} />
                  <span>{step.cmd}</span>
                </button>
              ))}
            </div>

            <div className="terminal-body">
              <div className="terminal-line input-line">
                <span className="terminal-prompt">RayFlow_dev %</span>
                <span className="terminal-cmd-text">{cliSteps[cliStep].cmd}</span>
              </div>
              <div className="terminal-output">
                {cliSteps[cliStep].output.map((line, lIdx) => {
                  let cls = 'terminal-out-line';
                  if (line.includes('✔')) cls += ' text-green';
                  if (line.includes('🚀')) cls += ' text-cyan';
                  if (line.includes('➤')) cls += ' text-purple';
                  if (line.includes('🎉')) cls += ' text-bold';
                  return (
                    <div key={lIdx} className={cls}>
                      {line}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="terminal-footer">
              <span>Interactive CLI Simulator • 点击上方 Tab 可手动运行装配指令</span>
              <span className="blink-cursor" />
            </div>
          </div>
        </div>
      </section>

      {/* Deployment & Pricing Card List */}
      <section id="pricing" className="section-wrapper section-divider-top bg-slate-50-50">
        <div className="section-header">
          <div className="section-pre">DEPLOYMENT MATRIX</div>
          <h2>灵活的多渠道部署服务方案</h2>
          <p>无论您是个人极客团队探索流计算，还是企业级金融合规部署，RayFlow 均可快速落地</p>
        </div>

        <div className="pricing-grid">
          {pricingPlans.map((pricingPlan) => {
            const cardClassName = pricingPlan.highlighted ? 'pricing-card recommend' : 'pricing-card';
            const buttonClassName = pricingPlan.highlighted ? 'btn-price filled' : 'btn-price';

            return (
              <div className={cardClassName} key={pricingPlan.title}>
                {pricingPlan.highlighted && <div className="card-ribbon font-semibold">RECOMMENDED</div>}
                <h3 className="price-title">{pricingPlan.title}</h3>
                <p className="price-desc">{pricingPlan.subtitle}</p>
                <div className="price-num">
                  {pricingPlan.price} <span>/ {pricingPlan.period}</span>
                </div>
                <div className="price-divider" />
                <ul className="price-features">
                  {pricingPlan.features.map((feature, fIdx) => (
                    <li key={fIdx} className={feature.available ? '' : 'text-disabled'}>
                      {feature.available ? (
                        <Check className="feature-check-icon" size={16} />
                      ) : (
                        <X className="feature-check-icon text-red" size={16} />
                      )}
                      <span>{feature.text}</span>
                    </li>
                  ))}
                </ul>
                {pricingPlan.ctaHref ? (
                  <a
                    href={pricingPlan.ctaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClassName}
                  >
                    {pricingPlan.ctaLabel}
                  </a>
                ) : (
                  <button type="button" onClick={handleScrollToForm} className={buttonClassName}>
                    {pricingPlan.ctaLabel}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Demo Consultation Form Section */}
      <section id="contact-demo" className="section-wrapper demo-section section-divider-top">
        <div className="demo-copy">
          <div className="badge-tag">
            <span /> Demo Booking
          </div>
          <h2>开启您的实时湖仓之旅</h2>
          <p>
            如果您正在为企业内部构建流计算作业的托管管控台，或者推进 Apache Paimon 湖仓架构的落地，欢迎与我们沟通。
          </p>
          <p className="demo-sub-copy">
            RayFlow 的技术方案架构师将在 24 小时内与您排期，并在本地或专有 VPC 网络拉起一站式专享演示环境。
          </p>
        </div>
        
        <div className="demo-form-card">
          {!formSubmitted ? (
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label htmlFor="contact-name">您的姓名 *</label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  placeholder="例如：张经理"
                  className="form-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="contact-company">企业名称</label>
                <input
                  id="contact-company"
                  type="text"
                  placeholder="您的组织/企业全称"
                  className="form-input"
                  value={company}
                  onChange={(event) => setCompany(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="contact-email">企业工作邮箱 *</label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  placeholder="name@company.com"
                  className="form-input"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
              {submitError ? <p className="form-error">{submitError}</p> : null}
              <div className="form-group">
                <label htmlFor="contact-plan">目标方案咨询</label>
                <select
                  id="contact-plan"
                  className="form-select"
                  value={plan}
                  onChange={(event) => setPlan(event.target.value)}
                >
                  <option value="企业私有部署版">企业私有部署版 (VPC 专有网络专属演示)</option>
                  <option value="开源社区版">开源社区版 (自建自研架构交流)</option>
                </select>
              </div>
              <button type="submit" className="btn-form-submit">
                提交演示排期申请
                <ArrowRight size={16} />
              </button>
            </form>
          ) : (
            <div className="form-success-alert">
              <div className="success-icon-badge">🎉</div>
              <h3>邮件草稿已准备</h3>
              <p className="form-success-detail">
                已打开默认邮件客户端，请发送邮件至 support@bulolo.cn，我们会尽快与您（{email}）取得沟通。
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="footer">
        <div className="footer-top">
          <div className="footer-brand-column">
            <div className="nav-brand">
              <div className="nav-logo-icon">R</div>
              <span>RayFlow</span>
            </div>
            <p>基于 Flink & Paimon 的流批一体流计算开发平台与湖仓任务编排控制面。</p>
          </div>
          {footerGroups.map((group) => (
            <div key={group.title} className="footer-column">
              <h4>{group.title}</h4>
              <ul>
                {group.links.map((link) => (
                  <li key={link.label}>
                    {link.external ? (
                      <a href={link.href} target="_blank" rel="noopener noreferrer" className="footer-link">
                        {link.label}
                        <ExternalLink size={10} className="footer-link-external-icon" />
                      </a>
                    ) : (
                      <a href={link.href} className="footer-link">
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer-bottom">
          <p>© 2026 RayFlow. All rights reserved.</p>
          <p>Designed with ❤️ for Next-Gen Streaming Data Platform.</p>
        </div>
      </footer>
    </div>
  );
}
