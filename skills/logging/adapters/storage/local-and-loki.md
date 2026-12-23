# 存储适配器：Local / Docker (`jq`) 与 Grafana Loki 3.x

> **契约状态**：`verified-contract`（P0）  
> **参考资产**：[loki.yaml](../../assets/gla-stack/loki.yaml) · [docker-jq-recipes.sh](../../assets/queries/docker-jq-recipes.sh) · [loki-logql-recipes.logql](../../assets/queries/loki-logql-recipes.logql)  
> **核心基线**：[选型矩阵](../../references/selection-matrix.md) · [分析与告警](../../references/analytics-alerting.md)

---

## 1. 模式 A · 本地文件 / Docker + `jq`（M1–M2 零平台基线）

适合小型脚本、单体应用、低配主机或作为集中平台宕机时的兜底排查通道。

### 1.1 Docker 日志驱动与轮转底线

- 默认 `json-file` 驱动**默认不轮转**，生产容器必须在 Compose 或 `docker run` 中显式配置轮转（如 `max-size: "20m"`、`max-file: "5"`，单容器约 100 MB 窗口）；修改驱动配置须重建容器才生效。
- `local` 驱动自带轮转与压缩，但部分基于 Docker API 的采集配置对 `json-file` 兼容性更佳；接入集中采集前先以 `docker inspect --format '{{.HostConfig.LogConfig.Type}}' <container>` 核实实际驱动。
- 严禁依赖已删除旧容器的本地日志：需要跨发布回溯时再升级至 M3 集中存储。

### 1.2 标准 `jq` 排查规则

- **严禁加 `docker logs -t`**：额外时间戳前缀会破坏 NDJSON 格式。
- 始终通过 `jq -Rc 'fromjson? | objects | ...'` 兼容第三方非 JSON 诊断行，并用白名单字段投影避免打印无关大字段。完整命令集见 [docker-jq-recipes.sh](../../assets/queries/docker-jq-recipes.sh)。

---

## 2. 模式 B · Grafana Loki 3.x（M3–M5 集中存储基线）

### 2.1 TSDB Schema v13 核心配置

Loki 3.x 官方基线强制采用 **TSDB 索引 + Schema v13 + `24h` 索引周期**（已弃用旧版 `boltdb-shipper`）：

- `schema_config.configs[].store: tsdb`
- `schema_config.configs[].schema: v13`
- `schema_config.configs[].index.period: 24h`（Compactor 自动过期清理**强依赖 `24h`**）
- `from`: 覆盖最早需要接收的 UTC 日期（如 `2024-01-01`）
- `analytics.reporting_enabled: false`（关闭非必要遥测上报）

### 2.2 标签策略与 Structured Metadata 双模式

| 模式 | 配置 | 适用场景 | 约束 |
| --- | --- | --- | --- |
| **轻量纯 JSON 模式（单机推荐起步）** | `allow_structured_metadata: false` | 单机中小流量，应用已输出规范 NDJSON | 流标签仅留 `service_name`、`environment`；`traceId`/`release`/`status`/`durationMs` 保留在 JSON 正文，先子串预过滤再 `\| json` |
| **Structured Metadata / OTLP 模式** | `allow_structured_metadata: true`（需 TSDB v13） | 接入 OpenTelemetry OTLP 管线或多服务按 `trace_id`/`service_instance_id` 高频筛选 | 不建倒排索引、免正则直接过滤，仍受单行总大小与字段数限额约束 |

**高基数硬红线**：无论哪种模式，严禁将 `traceId`、`requestId`、`userId`、容器 ID、URL 路径或高频 `release` 建为 Loki 索引流标签（Stream Labels）。

### 2.3 自动过期清理与容量治理

1. **必要配置闭环**：
   - `limits_config.retention_period: 168h`（单机起步 7 天，上线 24–72 小时实测后再校准）
   - `limits_config.reject_old_samples: true` 与 `reject_old_samples_max_age: 168h`（防时钟异常或旧日志回放导致索引膨胀）
   - `compactor.retention_enabled: true`、`compactor.compaction_interval: 10m`、`compactor.retention_delete_delay: 2h`、`compactor.delete_request_store: filesystem`（对象存储集群改为对应对象存储后端）
2. **异步特性提醒**：保留期**不是磁盘硬上限**；过期块会在 `retention_period + retention_delete_delay + compaction_interval` 之后由后台异步回收。未到该观察窗口前严禁将过期清理标为 `已实现`。
3. **容量预算公式**：单机可用空间需覆盖 `日均增量 × 保留天数 × (1.5~2.0) + WAL + Compactor 临时空间 + Docker 本地轮转 + 业务镜像构建余量`。

### 2.4 本地文件系统 → 对象存储演进与备份迁移

- **单机本地卷**：`object_store: filesystem` + `/loki` 独立具名持久卷，满足单机跨发布回溯，但单盘故障不可恢复（需定期备份配置与关键快照）。
- **对象存储演进（M4/M5）**：日志量增长或需高可用时，切换 `object_store` 为 S3 / MinIO / 兼容 S3 的对象存储，配置对象存储生命周期规则作为 Compactor 清理的兜底安全网；多租户场景开启 `auth_enabled: true` 并由接入网关注入 `X-Scope-OrgID`。

---

## 3. 离线配置校验与 LogQL 参考

- 镜像内静态配置检验：
  ```sh
  docker run --rm -v "$PWD/loki.yaml:/etc/loki/loki.yaml:ro" \
    grafana/loki:<pinned> -config.file=/etc/loki/loki.yaml -verify-config
  ```
- 标准查询与防误计聚合模板见 [loki-logql-recipes.logql](../../assets/queries/loki-logql-recipes.logql) 与 [分析与告警规范](../../references/analytics-alerting.md)。
