import { defineConfig } from 'vitepress'
import pkg from '../package.json' with { type: 'json' }

export default defineConfig({
  srcDir: 'docs',
  title: 'RayFlow 文档',
  description: 'RayFlow 下一代湖流平台 · Flink + Paimon + Fluss + Flink Kubernetes Operator 流批一体开发运维控制层文档',
  lang: 'zh-CN',
  head: [['link', { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }]],

  themeConfig: {
    logo: '/logo.svg',

    nav: [
      { text: '首页', link: '/' },
      { text: '使用指南', link: '/guide/admin-console', activeMatch: '/guide/' },
      { text: '部署运维', link: '/deployment/docker', activeMatch: '/deployment/' },
      { text: 'API', link: '/api/rest', activeMatch: '/api/' },
      { text: '更新日志', link: '/about/changelog' },
      {
        text: `v${pkg.version}`,
        link: 'https://github.com/bulolo/RayFlow'
      },
    ],

    sidebar: {
      '/guide/': [
        {
          text: '产品入门',
          items: [
            { text: '产品简介', link: '/guide/introduction' },
            { text: '快速开始', link: '/guide/quick-start' },
            { text: '系统架构', link: '/guide/architecture' },
          ],
        },
        {
          text: '控制台导航',
          items: [
            { text: '总览', link: '/guide/admin-console' },
            { text: '开发运维', link: '/guide/flink-submission' },
            { text: 'Kubernetes Session', link: '/guide/kubernetes-session' },
            { text: '任务调度', link: '/guide/scheduler' },
            { text: '资源中心', link: '/guide/resource-center' },
            { text: '配置中心与平台管理', link: '/guide/configuration' },
          ],
        },
        {
          text: '扩展与集成',
          items: [
            { text: '插件与开放 API', link: '/guide/plugins-open-api' },
            { text: '外部 Standalone JAR', link: '/guide/flink-standalone-jars' },
            { text: '技术栈集成', link: '/guide/integrations' },
          ],
        },
      ],

      '/deployment/': [
        {
          text: '部署',
          items: [
            { text: 'Docker 开发环境', link: '/deployment/docker' },
            { text: 'Kubernetes Helm', link: '/deployment/helm' },
            { text: '升级、回滚与排障', link: '/deployment/operations' },
            { text: 'Pulse 许可证', link: '/deployment/pulse-license' },
          ],
        },
      ],

      '/api/': [
        {
          text: '开发参考',
          items: [
            { text: 'REST API', link: '/api/rest' },
            { text: '环境变量', link: '/api/config' },
          ],
        },
      ],

      '/about/': [
        {
          text: '项目',
          items: [
            { text: '更新日志', link: '/about/changelog' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/bulolo/RayFlow' },
    ],

    footer: {
      message: 'Released under the RayFlow License (Apache 2.0 with brand restrictions).',
      copyright: 'Copyright © 2026 RayFlow Team',
    },

    search: {
      provider: 'local',
    },

    outline: {
      level: [2, 3],
      label: '本页目录',
    },
  },
})
