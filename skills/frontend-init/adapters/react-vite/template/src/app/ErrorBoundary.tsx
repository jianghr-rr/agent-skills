import { Component, type ErrorInfo, type ReactNode } from "react";
import { recordLocalEvent } from "../shared/observability.js";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    recordLocalEvent({ eventType: "render-error", status: "caught" });
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <main style={{ maxWidth: 720, margin: "40px auto", padding: "0 16px" }} role="alert">
          <h1>页面渲染异常</h1>
          <p style={{ color: "var(--fi-muted)" }}>已记录本地脱敏事件，可尝试恢复当前视图。</p>
          <button type="button" onClick={this.handleReset}>
            重新加载视图
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
