---
layout: home

hero:
  name: "RayFlow"
  text: "下一代湖流平台 · Streaming Lakehouse 控制层"
  tagline: 面向 Apache Flink、Apache Paimon、StarRocks 与 Apache Fluss，提供作业开发、运行运维、资源浏览、任务编排、配置中心和执行审计的一体化控制台。
  image:
    src: /logo.svg
    alt: RayFlow
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quick-start
    - theme: alt
      text: 使用指南
      link: /guide/admin-console
    - theme: alt
      text: 部署环境
      link: /deployment/docker

features:
  - title: 开发运维闭环
    details: Flink SQL/JAR 作业开发、变量替换、SQL 校验、格式化、预览、提交、状态追踪与 Flink UI 跳转在同一页面完成。
  - title: 资源中心
    details: 统一管理 Flink、Paimon、StarRocks、Fluss、Kafka、Debezium、Flink JAR 和工作空间对象存储。
  - title: 任务调度
    details: 以 Flink 作业为节点，通过可发布 DAG、Cron、重试、超时和并发策略编排批处理链路。
  - title: 湖仓与数仓浏览
    details: Paimon 支持库表、Schema、表定义、快照、manifest、index 和文件浏览；StarRocks 支持库表、分区、预览和物化视图操作。
  - title: 多工作空间管理
    details: 超级管理员治理平台与工作空间，工作空间管理员维护成员、资源、插件、配置和权限边界。
  - title: 工程规范
    details: Flyway 管理数据库迁移，OpenAPI 生成前端 SDK，Makefile 收口启动、检查、格式化、依赖准备和测试数据初始化。
---

<script setup>
import { ref, onMounted } from 'vue'

const links = ref({
  admin: 'https://rayflow.bulolo.cn',
  docs: 'https://docs.rayflow.bulolo.cn',
  github: 'https://github.com/bulolo/RayFlow'
})

onMounted(() => {
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    links.value = {
      admin: 'http://localhost:8080',
      docs: 'http://localhost:8003',
      github: 'https://github.com/bulolo/RayFlow'
    }
  }
})
</script>

<div class="home-content">

## 快速启动

<div class="code-block-wrapper">

::: code-group

```bash [开发环境]
git clone https://github.com/bulolo/RayFlow.git
cd RayFlow

# 初始化配置并启动全栈开发环境
make dev-init
make dev-up
```

```bash [生产部署]
git clone https://github.com/bulolo/RayFlow.git
cd RayFlow

make prod-init
# 检查 deploy/.env 中的镜像版本与密钥
make prod-up
make setup-prod
```

:::

</div>

<div class="service-grid">
  <a :href="links.admin" class="service-item" target="_blank">
    <div class="icon-box">
      <svg class="service-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/></svg>
    </div>
    <div class="service-info">
      <strong>Admin 控制台</strong>
      <span>{{ links.admin.replace('https://', '').replace('http://', '') }}</span>
    </div>
  </a>
  <a :href="links.docs" class="service-item" target="_blank">
    <div class="icon-box">
      <svg class="service-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></svg>
    </div>
    <div class="service-info">
      <strong>文档中心</strong>
      <span>{{ links.docs.replace('https://', '').replace('http://', '') }}</span>
    </div>
  </a>
  <a :href="links.github" class="service-item" target="_blank">
    <div class="icon-box">
      <svg class="service-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>
    </div>
    <div class="service-info">
      <strong>GitHub</strong>
      <span>bulolo/RayFlow</span>
    </div>
  </a>
</div>

## 技术栈

<div class="tech-stack-grid">
  <a class="tech-stack-card" href="https://flink.apache.org/" target="_blank">
    <img class="no-zoom" src="/tech-logos/flink.png" alt="Apache Flink">
    <strong>Apache Flink</strong>
    <span>流批一体计算运行时，承载 SQL/JAR 作业提交、状态同步和 Flink UI 跳转。</span>
  </a>
  <a class="tech-stack-card" href="https://paimon.apache.org/" target="_blank">
    <img class="no-zoom" src="/tech-logos/paimon-icon.svg" alt="Apache Paimon">
    <strong>Apache Paimon</strong>
    <span>湖仓表存储，支持 Catalog、库表、Schema、快照、Manifest 和文件浏览。</span>
  </a>
  <a class="tech-stack-card" href="https://www.starrocks.io/" target="_blank">
    <img class="no-zoom" src="/tech-logos/starrocks-icon.svg" alt="StarRocks">
    <strong>StarRocks</strong>
    <span>实时分析库，提供库表浏览、分区、预览、SQL 命令和物化视图操作。</span>
  </a>
  <a class="tech-stack-card" href="https://fluss.apache.org/" target="_blank">
    <img class="no-zoom" src="/tech-logos/fluss-icon.svg" alt="Apache Fluss">
    <strong>Apache Fluss</strong>
    <span>湖流一体实时数据通道方向，提供集群登记与 Topic 管理入口。</span>
  </a>
  <a class="tech-stack-card" href="https://github.com/apache/flink-kubernetes-operator" target="_blank">
    <img class="no-zoom" src="/tech-logos/kubernetes.svg" alt="Flink Kubernetes Operator">
    <strong>Flink K8s Operator</strong>
    <span>K8s Application 运行闭环，支持镜像发布、FlinkDeployment、Savepoint、诊断和资源回收。</span>
  </a>
</div>

## 产品预览

<div class="screenshot-grid">
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/8.png" alt="控制台总览">
    </div>
    <figcaption>
      <strong>控制台总览</strong>
      <span>汇总作业、资源、调度与近期操作。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/3.png" alt="资源中心">
    </div>
    <figcaption>
      <strong>资源中心</strong>
      <span>集中管理 Flink、Paimon、StarRocks、Fluss、Kafka、Debezium 和 JAR 资源。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/1.png" alt="开发作业编辑器">
    </div>
    <figcaption>
      <strong>开发作业编辑器</strong>
      <span>Flink SQL/JAR 作业研发、变量、校验和提交。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/2.png" alt="开发运维视图">
    </div>
    <figcaption>
      <strong>开发运维视图</strong>
      <span>作业状态、Flink Job ID、运行操作和运维筛选。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/5.png" alt="任务调度">
    </div>
    <figcaption>
      <strong>任务调度</strong>
      <span>基于发布版本、Cron 和 DAG 编排开发运维内的 Flink 作业。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/4.png" alt="Paimon 湖仓浏览">
    </div>
    <figcaption>
      <strong>Paimon 湖仓浏览</strong>
      <span>浏览库表、表定义、快照、manifest 和文件。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/6.png" alt="StarRocks 管理">
    </div>
    <figcaption>
      <strong>StarRocks 管理</strong>
      <span>库表浏览、SQL 命令、数据预览、分区和物化视图操作。</span>
    </figcaption>
  </figure>
  <figure>
    <div class="img-wrapper">
      <img src="/screenshots/7.png" alt="配置中心">
    </div>
    <figcaption>
      <strong>配置中心</strong>
      <span>组织、用户、租户和平台配置的统一管理入口。</span>
    </figcaption>
  </figure>
</div>

</div>

<style>
.home-content {
  max-width: 1180px;
  margin: 0 auto;
  padding: 2rem 24px 3rem;
}

.home-content h2 {
  margin-top: 2.5rem;
  margin-bottom: 1rem;
  font-size: 1.55rem;
  font-weight: 700;
  border-bottom: 1px solid var(--vp-c-divider);
  padding-bottom: 0.55rem;
}

.code-block-wrapper {
  margin-bottom: 1.5rem;
}

.service-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
  margin-bottom: 0.5rem;
}

.service-item {
  display: flex;
  align-items: center;
  padding: 1rem;
  background: var(--vp-c-bg-soft);
  border: 1px solid transparent;
  border-radius: 12px;
  text-decoration: none !important;
  transition: all 0.2s ease;
}

.service-item:hover {
  transform: translateY(-2px);
  background: var(--vp-c-bg-elv);
  box-shadow: 0 4px 12px rgba(0,0,0,0.05);
}

.icon-box {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  background: var(--vp-c-brand-soft);
  border-radius: 8px;
  margin-right: 0.75rem;
  color: var(--vp-c-brand-1);
  flex-shrink: 0;
}

.service-icon {
  width: 20px;
  height: 20px;
}

.service-info {
  display: flex;
  flex-direction: column;
}

.service-info strong {
  color: var(--vp-c-text-1);
  font-size: 0.95rem;
  font-weight: 600;
}

.service-info span {
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8rem;
}

.tech-stack-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 1rem;
}

.tech-stack-card {
  display: flex;
  min-height: 210px;
  flex-direction: column;
  justify-content: flex-start;
  gap: 0.85rem;
  padding: 1.25rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 18px;
  background:
    radial-gradient(circle at 12% 10%, rgba(50, 125, 140, 0.12), transparent 34%),
    linear-gradient(145deg, rgba(255, 255, 255, 0.98), rgba(248, 250, 252, 0.92));
  box-shadow: 0 12px 34px rgba(15, 23, 42, 0.07);
  color: var(--vp-c-text-1);
  text-decoration: none !important;
}

.tech-stack-card img {
  width: 100%;
  height: 72px;
  object-fit: contain;
  object-position: center;
}

.tech-stack-card strong {
  font-size: 1.05rem;
}

.tech-stack-card span {
  flex: 1;
  color: var(--vp-c-text-2);
  font-size: 0.92rem;
  line-height: 1.65;
}

.screenshot-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 1.25rem;
}

.screenshot-grid figure {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin: 0;
  padding: 0.75rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 18px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  box-shadow: 0 14px 36px rgba(15, 23, 42, 0.08);
}

.screenshot-grid .img-wrapper {
  position: relative;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
}

.screenshot-grid .img-wrapper::after {
  position: absolute;
  right: 0.75rem;
  bottom: 0.65rem;
  padding: 0.25rem 0.55rem;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.72);
  color: #fff;
  content: "点击放大";
  font-size: 0.72rem;
  opacity: 0;
  transition: opacity 0.18s ease;
}

.screenshot-grid figure:hover .img-wrapper::after {
  opacity: 1;
}

.screenshot-grid img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  object-position: top center;
  border-radius: 10px;
  transition: transform 0.24s ease;
}

.screenshot-grid figure:hover img {
  transform: scale(1.02);
}

.screenshot-grid figcaption {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.screenshot-grid strong {
  font-size: 1rem;
}

.screenshot-grid span {
  color: var(--vp-c-text-2);
  font-size: 0.9rem;
}
</style>
