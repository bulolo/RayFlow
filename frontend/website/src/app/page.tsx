const capabilities = [
  'Flink 作业发布与状态跟踪',
  'Savepoint 生命周期管理',
  'Fluss Topic 与 Paimon Catalog 统一入口',
  '面向团队项目的权限与配置管理',
];

export default function Home() {
  return (
    <main className="site-shell">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">RayFlow Platform</p>
          <h1>RayFlow</h1>
          <p className="summary">
            面向 Flink、Fluss、Paimon 的任务发布和数据湖流处理管理平台。
          </p>
          <a className="primary-link" href="/docs">
            查看文档
          </a>
        </div>
      </section>
      <section className="capabilities">
        {capabilities.map((item) => (
          <article key={item}>
            <span />
            <p>{item}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
