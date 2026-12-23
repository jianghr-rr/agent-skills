# 采集器适配器：Grafana Alloy

> **契约状态**：`verified-contract`（P0 · 替代已于 2026-03-02 EOL 的 Promtail）  
> **参考资产**：[config.alloy](../../assets/gla-stack/config.alloy) · [compose.yaml](../../assets/gla-stack/compose.yaml)  
> **核心基线**：[核心标准](../../references/core-standards.md) · [安全与隐私](../../references/security-privacy.md) · [选型矩阵](../../references/selection-matrix.md)

---

## 1. 适用场景与资源基线

- **适用场景**：Grafana Loki 生态的默认官方日志采集器，原生支持 Docker 容器自动发现、本地文件/systemd journald 采集、Kubernetes Pod 日志与 OpenTelemetry OTLP 管线。
- **资源基线**：单机 Docker 轻量场景空闲约 `40–70 MiB`，建议容器限制 `mem_limit: 256m`、`cpus: 0.50`（重负载或多容器汇聚按实测上调）。
- **版本与语法约束**：使用现代 Alloy 1.x 语法（如 `v1.22.1+`），读取环境变量统一用 **`sys.env("VAR_NAME")`**（不使用旧版 `env()`）。

---

## 2. 目标发现与精确范围过滤（Docker / File / Journald）

### 2.1 Docker 容器发现（最小权限）

- **严禁让 Alloy 直接挂载 `/var/run/docker.sock`**；统一指向内部只读代理 `DOCKER_PROXY_URL`（如 `http://socket-proxy:2375`）。
- **单目标容器字面精确匹配**：避免环境变量含正则元字符导致范围扩大，优先采用 `keepequal` 比对 `"/" + sys.env("TARGET_CONTAINER_NAME")`：
  ```alloy
  discovery.relabel "target_app" {
    targets = discovery.docker.local.targets

    rule {
      target_label = "__tmp_expected_name"
      replacement  = "/" + sys.env("TARGET_CONTAINER_NAME")
    }
    rule {
      source_labels = ["__meta_docker_container_name"]
      target_label  = "__tmp_expected_name"
      action        = "keepequal"
    }
  }
  ```
- **同机多项目显式白名单**：使用 Docker Label（例如 `logging.enabled=true`、`logging.service=<name>`、`logging.env=<env>`）过滤并校验白名单枚举，**严禁采集日志栈自身容器或未声明接入的同机无关容器**。

### 2.2 文件与 Linux `journald` 采集

- 文件采集使用 `local.file_match` + `loki.source.file`，仅挂载受限只读日志目录；
- `systemd` 宿主机使用 `loki.source.journal` 并以只读 `systemd-journal` 组权限运行，严格按 `_SYSTEMD_UNIT` 过滤目标服务。

---

## 3. 结构化清洗、反向过滤与低基数标签控制

1. **丢弃非 JSON 噪声**：`stage.json` 开启 `drop_malformed = true`，过滤第三方库或运行时打印的非 JSON 诊断行，且**不将丢弃原文打印至 Alloy 自身日志**。
2. **Go RE2 无负向前瞻的反向过滤**：需校验某字段必须等于白名单值（否则丢弃）时，使用 `stage.template` + `stage.drop`：
   ```alloy
   stage.template {
     source   = "proc_check"
     template = "{{ if eq .service \"app-web\" }}ok{{ else }}drop{{ end }}"
   }
   stage.drop {
     source              = "proc_check"
     value               = "drop"
     drop_counter_reason = "non_target_service"
   }
   ```
3. **阻断开发态预览事件**：对已知开发预览类事件（如 `magic_link_dev_preview` / `login_link_preview`）配置显式 `stage.drop` 作为采集侧二次兜底。
4. **强制收口低基数流标签**：管道末尾使用 `stage.label_keep { values = ["service_name", "environment"] }`，剔除自动附带的容器 ID、主机名等高基数标签；**绝不将 `traceId`、`userId`、`requestId`、`release` 写入 `stage.labels`**。
5. **重要安全提醒**：`stage.json` 仅抽取字段供过滤，**不会修改或脱敏原始日志正文**；脱敏必须在应用源头（`LG07`）完成。
6. **多行合并**：仅对无法改造为单行 JSON 的遗留文本应用（如多行堆栈）使用 `stage.multiline`（设 `max_lines` 与 `max_wait_time` 上限）；现代 NDJSON 应用严禁开启多行合并。

---

## 4. 背压、断点持久化与最小权限传输

- **断点持久化**：启动参数必须指定 `--storage.path=/var/lib/alloy/data` 并挂载独立持久具名卷，保留容器日志读取位置（positions）。注意：读取位置不等于下游写入确认，Loki 长时间不可用、重试耗尽或容器日志轮转覆盖仍可能产生缺口或少量重复，不得承诺严格一次投递。
- **管理口收口**：启动参数绑定 `--server.http.listen-addr=127.0.0.1:12345`，严禁暴露 Alloy UI/调试端口至宿主机公网。
- **跨主机传输**：向远端独立日志服务器推送时，`loki.write` 必须配置 `https://` URL、TLS 校验与 `basic_auth` / `bearer_token`（或 mTLS），并配置合理 `batch_size`/`batch_wait` 与重试退避参数。

---

## 5. 从已 EOL 的 Promtail 迁移至 Alloy

Promtail 已于 **2026-03-02** 停止维护与安全更新。遇到存量 Promtail 部署时：

1. 使用 Alloy 内置工具生成初稿：
   ```sh
   alloy convert --source-format=promtail --output=config.alloy promtail.yaml
   ```
2. 人工复核四项重点：容器发现是否已改为经由 `socket-proxy`、环境变量是否使用 `sys.env()`、`stage.label_keep` 是否去除高基数标签、以及 `--storage.path` 持久卷是否就位。
3. 使用镜像内离线语法验证：
   ```sh
   docker run --rm --network none \
     -e DOCKER_PROXY_URL=http://socket-proxy:2375 \
     -e TARGET_CONTAINER_NAME=example-web \
     -e LOG_ENVIRONMENT=rehearsal \
     -e SERVICE_NAME=app-web \
     -v "$PWD/config.alloy:/etc/alloy/config.alloy:ro" \
     grafana/alloy:<pinned> validate /etc/alloy/config.alloy
   ```

---

## 6. 常见断流排障检查点

1. **发现 0 个目标**：核查 `socket-proxy` 是否开启 `NETWORKS=1`、`CONTAINERS=1`、`EVENTS=1`、`INFO=1`，以及容器名是否包含前导 `/`；
2. **有目标但 Loki 无数据**：核查 Alloy 自身日志中的丢弃计数（`drop_counter_reason`）、非 JSON `drop_malformed` 误杀、以及 Loki `/ready` 与 `reject_old_samples` 报错；
3. **Alloy 内存飙升**：核查单行日志体积、多行缓存上限及下游 Loki 写入积压情况。
