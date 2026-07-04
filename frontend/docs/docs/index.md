---
layout: home

hero:
  name: "RayFlow"
  text: "实时流湖仓任务发布编排平台"
  tagline: 面向 Apache Flink、Apache Fluss 与 Apache Paimon，提供作业生命周期、Savepoint、流通道与数据湖 Catalog 的统一管理入口。
  image:
    src: /logo.svg
    alt: RayFlow
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quick-start
    - theme: alt
      text: 系统架构
      link: /guide/architecture
    - theme: alt
      text: GitHub
      link: https://github.com/bulolo/RayFlow

features:
  - icon: ⚡
    title: Flink 作业编排
    details: 管理 SQL 与 JAR 作业、运行状态、并行度、取消操作和 Savepoint 快照请求。
  - icon: 🌊
    title: Fluss Topic 管理
    details: 提供实时流通道元数据入口，便于集中查看 Topic 与后续治理状态。
  - icon: ❄️
    title: Paimon Catalog 挂载
    details: 将数据湖 Catalog 纳入统一控制台，配合流批一体链路进行管理。
  - icon: 🧭
    title: 租户隔离
    details: 以租户收口作业、运行时和数据资源，为多团队协作保留扩展边界。
  - icon: 🔐
    title: 认证与 SDK
    details: 后端提供 JWT 认证接口，前端通过 Orval 生成强类型 API SDK。
  - icon: 🚀
    title: 本地一键启动
    details: 使用 Docker Compose 拉起 Spring Boot、Admin、Nginx、PostgreSQL 与 Redis。
---

<div class="home-content">

## 本地入口

<div class="service-grid">
  <a href="http://localhost:8080" class="service-item" target="_blank">
    <strong>管理后台</strong>
    <span>localhost:8080</span>
  </a>
  <a href="http://localhost:3000" class="service-item" target="_blank">
    <strong>后端 API</strong>
    <span>localhost:3000</span>
  </a>
  <a href="http://localhost:8004" class="service-item" target="_blank">
    <strong>官网站点（可选）</strong>
    <span>localhost:8004，需要单独启动</span>
  </a>
</div>

## 技术栈

<div class="tech-grid">
  <div>
    <h3>后端</h3>
    <p>Java 17、Spring Boot 3.3、MyBatis-Plus、PostgreSQL 16、Redis 7。</p>
  </div>
  <div>
    <h3>前端</h3>
    <p>Next.js 16、React 19、TypeScript、Tailwind CSS、Zustand、React Query、Orval。</p>
  </div>
  <div>
    <h3>数据组件</h3>
    <p>Apache Flink、Apache Fluss、Apache Paimon，围绕实时流处理和流湖仓一体化管理展开。</p>
  </div>
</div>

</div>

<style>
.home-content {
  max-width: 1152px;
  margin: 0 auto;
  padding: 2rem 24px 3rem;
}

.home-content h2 {
  margin-top: 2.5rem;
  margin-bottom: 1rem;
  font-size: 1.5rem;
  font-weight: 600;
  border-bottom: 1px solid var(--vp-c-divider);
  padding-bottom: 0.5rem;
}

.service-grid,
.tech-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1rem;
}

.service-item,
.tech-grid > div {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 1rem;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  text-decoration: none !important;
}

.service-item strong,
.tech-grid h3 {
  color: var(--vp-c-text-1);
  font-size: 1rem;
  font-weight: 600;
  margin: 0;
}

.service-item span {
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
  font-size: 0.85rem;
}

.tech-grid p {
  margin: 0;
  color: var(--vp-c-text-2);
  line-height: 1.7;
}
</style>
