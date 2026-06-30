'use client';

import React, { useState } from 'react';
import './page.css';

interface FeatureCardProps {
  icon: string;
  title: string;
  description: string;
}

function FeatureCard({ icon, title, description }: FeatureCardProps) {
  return (
    <div className="feature-card">
      <div className="feature-icon-wrapper">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || 'http://localhost:8003';

export default function Home() {
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [name, setName] = useState('');
  const [plan, setPlan] = useState('企业私有部署版');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !name) {
      alert('请填写真实联系姓名与邮箱。');
      return;
    }
    setFormSubmitted(true);
  };

  const handleScrollToForm = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    e.preventDefault();
    const element = document.getElementById('contact-demo');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="site-wrapper">
      {/* 1. 导航栏 (Navbar) */}
      <header className="navbar">
        <div className="nav-brand">
          <div className="nav-logo-icon">R</div>
          RayFlow
        </div>
        <nav className="nav-links">
          <a href="#features" className="nav-item">产品特性</a>
          <a href="#pricing" className="nav-item">部署方案</a>
          <a href="#contact-demo" onClick={handleScrollToForm} className="nav-item">预约演示</a>
          <a href={docsUrl} className="nav-item">文档</a>
        </nav>
        <div className="nav-actions">
          <a href="http://localhost:8080/login" className="btn-ghost">登录控制台</a>
          <a href="http://localhost:8080/" className="btn-primary-sm">进入演示</a>
        </div>
      </header>

      {/* 2. 英雄主形象宣传区 (Hero Section) */}
      <section className="hero">
        <div className="badge-tag">
          <span /> Next-Gen Streaming Platform
        </div>
        <h1>实时流计算与流数据湖编排平台</h1>
        <p className="hero-subtitle">
          RayFlow 面向 Flink、Fluss 和 Paimon 提供轻量级、大气的企业级流处理作业生命周期编排与统一管理入口。
        </p>
        <div className="hero-buttons">
          <a href="http://localhost:8080/" className="btn-gradient">免费试用演示</a>
          <a href="https://github.com/bulolo/RayFlow" target="_blank" rel="noopener noreferrer" className="btn-secondary">
            GitHub 开源
          </a>
        </div>
      </section>

      {/* 3. 核心优势卡片区 (Features Grid) */}
      <section id="features" className="section-wrapper">
        <div className="section-header">
          <h2>全链路实时流数据编排引擎</h2>
          <p>开箱即用，全面解决 Flink / Fluss / Paimon 体系的运维与开发痛点</p>
        </div>
        <div className="features-grid">
          <FeatureCard
            icon="⚡"
            title="Flink 作业一站式编排"
            description="支持 SQL 与 JAR 作业向导式提交。对作业运行状态、多版本 Savepoint 物理快照生命周期进行自动化追溯与调度。"
          />
          <FeatureCard
            icon="🌊"
            title="统一流湖仓一体入口"
            description="极速接入 Apache Fluss 极速实时流通道以及 Apache Paimon 数据湖。彻底打破流处理与冷存储的壁垒。"
          />
          <FeatureCard
            icon="🚀"
            title="多集群调度与物理隔离"
            description="自研多拓扑调度引擎，平滑对接 Kubernetes、YARN 或是 Local 混合资源集群，并提供租户级安全隔离隔离。"
          />
        </div>
      </section>

      {/* 4. 版本对比矩阵区 (Product Models & Pricing Compare) */}
      <section id="pricing" className="section-wrapper" style={{ borderTop: '1px solid rgba(255,255,255,0.03)' }}>
        <div className="section-header">
          <h2>灵活的部署与服务选择</h2>
          <p>无论您是开源极客团队，还是金融级企业，RayFlow 都有对应的开发方案</p>
        </div>
        <div className="pricing-grid">
          {/* 开源社区版 */}
          <div className="pricing-card">
            <h3 className="price-title">开源社区版</h3>
            <p className="price-desc">适合极客及中小型开发团队，完全自主掌控与流计算探索。</p>
            <div className="price-num">
              $0 <span>/ 永久免费</span>
            </div>
            <div className="price-divider" />
            <ul className="price-features">
              <li>核心 Flink 作业状态编排</li>
              <li>Savepoint 手动/自动创建</li>
              <li>Fluss & Paimon 目录挂载</li>
              <li>Apache 2.0 自由协议</li>
              <li>社区论坛与技术文档支持</li>
            </ul>
            <a href="https://github.com/bulolo/RayFlow" target="_blank" rel="noopener noreferrer" className="btn-price">
              GitHub 源码获取
            </a>
          </div>

          {/* 企业私有部署版 */}
          <div className="pricing-card recommend">
            <h3 className="price-title">企业私有部署版</h3>
            <p className="price-desc">完全单租户隔离，定制 VPC 部署，满足金融级合规与极高数据安全。</p>
            <div className="price-num">
              定制 <span>/ 提供尊享支持</span>
            </div>
            <div className="price-divider" />
            <ul className="price-features">
              <li>物理隔离的专用部署节点</li>
              <li>VPC 专有网络安全域物理隔离</li>
              <li>多租户细粒度 RBAC 权限与操作审计</li>
              <li>支持数据湖私有灾备与全量离线归档</li>
              <li>7x24 小时大客户尊享架构师技术支持</li>
            </ul>
            <button onClick={handleScrollToForm} className="btn-price filled">
              预约专属演示
            </button>
          </div>
        </div>
      </section>

      {/* 5. 预约专属演示区 (Demo Contact Form) */}
      <section id="contact-demo" className="section-wrapper demo-section" style={{ borderTop: '1px solid rgba(255,255,255,0.03)' }}>
        <div className="demo-copy">
          <h2>开启您的实时流计算之旅</h2>
          <p>
            提交您的业务诉求与联系方式，RayFlow 的资深解决方案专家将在 24 小时内为您排期并拉起专属的环境演示，定制您专属的流湖一体化仓方案。
          </p>
        </div>
        <div className="demo-form-card">
          {!formSubmitted ? (
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>您的姓名 *</label>
                <input
                  type="text"
                  required
                  placeholder="例如：张经理"
                  className="form-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>公司名称</label>
                <input
                  type="text"
                  placeholder="您的企业/组织名称"
                  className="form-input"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>工作邮箱 *</label>
                <input
                  type="email"
                  required
                  placeholder="name@company.com"
                  className="form-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>当前关注版本</label>
                <select
                  className="form-select"
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                >
                  <option value="企业私有部署版">企业私有部署版 (VPC 专有域安全隔离)</option>
                  <option value="开源社区版">开源社区版 (自建与极客学习)</option>
                </select>
              </div>
              <button type="submit" className="btn-form-submit" style={{ marginTop: '10px' }}>
                提交演示排期申请
              </button>
            </form>
          ) : (
            <div className="form-success-alert">
              🎉 申请成功！<br />
              <span style={{ display: 'block', marginTop: '8px', fontSize: '13px', fontWeight: 500, color: 'var(--text-muted)' }}>
                您的专享演示预约已成功送达售前系统。我们的流数据架构专家会尽快与您（{email}）取得沟通，为您在本地拉起一站式流湖专享集群演示！
              </span>
            </div>
          )}
        </div>
      </section>

      {/* 6. 全球页脚 (Footer) */}
      <footer className="footer">
        <div className="footer-top">
          <div className="footer-brand-column">
            <div className="nav-brand">
              <div className="nav-logo-icon">R</div>
              RayFlow
            </div>
            <p>基于 Flink & Fluss 的流湖一体化任务发布平台，助力企业极致释放实时数据潜能。</p>
          </div>
          <div className="footer-column">
            <h4>产品介绍</h4>
            <ul>
              <li><a href="#features">核心特性</a></li>
              <li><a href="#pricing">方案与对比</a></li>
              <li><a href="http://localhost:8080/">管理控制台</a></li>
            </ul>
          </div>
          <div className="footer-column">
            <h4>开发资源</h4>
            <ul>
              <li><a href={docsUrl}>产品文档</a></li>
              <li><a href="https://github.com/bulolo/RayFlow" target="_blank" rel="noopener noreferrer">GitHub 源码</a></li>
              <li><a href="https://flink.apache.org" target="_blank" rel="noopener noreferrer">Apache Flink</a></li>
            </ul>
          </div>
          <div className="footer-column">
            <h4>法律合规</h4>
            <ul>
              <li><a href="#">服务条款</a></li>
              <li><a href="#">隐私政策</a></li>
              <li><a href="#">Apache 2.0 协议</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <p>© 2026 RayFlow. All rights reserved.</p>
          <p>Designed with ❤️ for Next-Gen Streaming Data湖仓.</p>
        </div>
      </footer>
    </div>
  );
}
