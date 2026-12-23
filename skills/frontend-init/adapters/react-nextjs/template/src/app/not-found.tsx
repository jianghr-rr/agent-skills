export default function NotFoundPage() {
  return (
    <main style={{ padding: "2rem", maxWidth: "40rem", margin: "0 auto" }}>
      <h1>404 · 页面不存在</h1>
      <p>当前访问的地址未匹配到任何路由，请返回 __APP_NAME__ 首页。</p>
      <p style={{ marginTop: "1rem" }}>
        <a href="/">返回首页</a>
      </p>
    </main>
  );
}
