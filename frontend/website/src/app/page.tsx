'use client';

import type { FormEvent, MouseEvent, ReactNode } from 'react';
import { useState } from 'react';

import { siteConfig } from '@/config/site';
import {
  featureCards,
  footerLinkGroups,
  navLinks,
  pricingPlans,
  type FeatureCardContent,
  type PricingPlan,
} from '@/features/home/content';

function FeatureCard({ feature }: { feature: FeatureCardContent }) {
  return (
    <div className="feature-card">
      <div className="feature-icon-wrapper">{feature.icon}</div>
      <h3>{feature.title}</h3>
      <p>{feature.description}</p>
    </div>
  );
}

function SectionHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="section-header">
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}

function ExternalLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

function PricingCard({
  plan,
  onScrollToForm,
}: {
  plan: PricingPlan;
  onScrollToForm: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const cardClassName = plan.highlighted ? 'pricing-card recommend' : 'pricing-card';
  const buttonClassName = plan.highlighted ? 'btn-price filled' : 'btn-price';

  return (
    <div className={cardClassName}>
      <h3 className="price-title">{plan.title}</h3>
      <p className="price-desc">{plan.description}</p>
      <div className="price-num">
        {plan.price} <span>{plan.priceSuffix}</span>
      </div>
      <div className="price-divider" />
      <ul className="price-features">
        {plan.features.map((feature) => (
          <li key={feature}>{feature}</li>
        ))}
      </ul>
      {plan.ctaHref ? (
        <ExternalLink href={plan.ctaHref} className={buttonClassName}>
          {plan.ctaLabel}
        </ExternalLink>
      ) : (
        <button type="button" onClick={onScrollToForm} className={buttonClassName}>
          {plan.ctaLabel}
        </button>
      )}
    </div>
  );
}

export default function Home() {
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [name, setName] = useState('');
  const [plan, setPlan] = useState('企业私有部署版');

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email || !name) {
      setSubmitError('请填写真实联系姓名与邮箱。');
      return;
    }

    setSubmitError('');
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
      <header className="navbar">
        <div className="nav-brand">
          <div className="nav-logo-icon">R</div>
          RayFlow
        </div>
        <nav className="nav-links">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={link.action === 'scrollToForm' ? handleScrollToForm : undefined}
              className="nav-item"
            >
              {link.label}
            </a>
          ))}
        </nav>
        <div className="nav-actions">
          <a href={`${siteConfig.adminBaseUrl}/login`} className="btn-ghost">
            登录控制台
          </a>
          <a href={siteConfig.adminBaseUrl} className="btn-primary-sm">
            进入演示
          </a>
        </div>
      </header>

      <section className="hero">
        <div className="badge-tag">
          <span /> Next-Gen Streaming Platform
        </div>
        <h1>实时流计算与流数据湖编排平台</h1>
        <p className="hero-subtitle">
          RayFlow 面向 Flink、Fluss 和 Paimon 提供轻量级、大气的企业级流处理作业生命周期编排与统一管理入口。
        </p>
        <div className="hero-buttons">
          <a href={siteConfig.adminBaseUrl} className="btn-gradient">
            免费试用演示
          </a>
          <ExternalLink href={siteConfig.repositoryUrl} className="btn-secondary">
            GitHub 开源
          </ExternalLink>
        </div>
      </section>

      <section id="features" className="section-wrapper">
        <SectionHeader
          title="全链路实时流数据编排引擎"
          description="开箱即用，全面解决 Flink / Fluss / Paimon 体系的运维与开发痛点"
        />
        <div className="features-grid">
          {featureCards.map((feature) => (
            <FeatureCard key={feature.title} feature={feature} />
          ))}
        </div>
      </section>

      <section id="pricing" className="section-wrapper section-divider-top">
        <SectionHeader
          title="灵活的部署与服务选择"
          description="无论您是开源极客团队，还是金融级企业，RayFlow 都有对应的开发方案"
        />
        <div className="pricing-grid">
          {pricingPlans.map((pricingPlan) => (
            <PricingCard
              key={pricingPlan.title}
              plan={pricingPlan}
              onScrollToForm={handleScrollToForm}
            />
          ))}
        </div>
      </section>

      <section id="contact-demo" className="section-wrapper demo-section section-divider-top">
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
                <label htmlFor="contact-company">公司名称</label>
                <input
                  id="contact-company"
                  type="text"
                  placeholder="您的企业/组织名称"
                  className="form-input"
                  value={company}
                  onChange={(event) => setCompany(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="contact-email">工作邮箱 *</label>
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
                <label htmlFor="contact-plan">当前关注版本</label>
                <select
                  id="contact-plan"
                  className="form-select"
                  value={plan}
                  onChange={(event) => setPlan(event.target.value)}
                >
                  <option value="企业私有部署版">
                    企业私有部署版 (VPC 专有域安全隔离)
                  </option>
                  <option value="开源社区版">开源社区版 (自建与极客学习)</option>
                </select>
              </div>
              <button type="submit" className="btn-form-submit">
                提交演示排期申请
              </button>
            </form>
          ) : (
            <div className="form-success-alert">
              🎉 申请成功！
              <br />
              <span className="form-success-detail">
                您的专享演示预约已成功送达售前系统。我们的流数据架构专家会尽快与您（{email}）取得沟通，为您在本地拉起一站式流湖专享集群演示。
              </span>
            </div>
          )}
        </div>
      </section>

      <footer className="footer">
        <div className="footer-top">
          <div className="footer-brand-column">
            <div className="nav-brand">
              <div className="nav-logo-icon">R</div>
              RayFlow
            </div>
            <p>基于 Flink & Fluss 的流湖一体化任务发布平台，助力企业极致释放实时数据潜能。</p>
          </div>
          {footerLinkGroups.map((group) => (
            <div key={group.title} className="footer-column">
              <h4>{group.title}</h4>
              <ul>
                {group.links.map((link) => (
                  <li key={link.label}>
                    {link.external ? (
                      <ExternalLink href={link.href}>{link.label}</ExternalLink>
                    ) : (
                      <a href={link.href}>{link.label}</a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer-bottom">
          <p>© 2026 RayFlow. All rights reserved.</p>
          <p>Designed with ❤️ for Next-Gen Streaming Data湖仓.</p>
        </div>
      </footer>
    </div>
  );
}
