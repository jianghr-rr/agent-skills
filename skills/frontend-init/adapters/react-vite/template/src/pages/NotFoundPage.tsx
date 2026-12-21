interface NotFoundPageProps {
  onNavigateHome?: () => void;
}

export function NotFoundPage({ onNavigateHome }: NotFoundPageProps) {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: "0 16px" }}>
      <h1>页面不存在（404）</h1>
      <a
        href="/"
        onClick={(event) => {
          if (!onNavigateHome) return;
          event.preventDefault();
          onNavigateHome();
        }}
      >
        返回首页
      </a>
    </main>
  );
}
