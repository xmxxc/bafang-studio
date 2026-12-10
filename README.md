# 八方来财 · 基金工作台

Studio 提供浏览器里的基金账本。登录后可以按渠道维护持仓、记录交易与调仓、查看行情、自选和定投计划。微信小程序读取同一账号的数据，个人 MCP 客户端使用工作台签发的令牌访问账本。

## 本地运行

需要 Node.js 22、pnpm 10 以及可访问的 bafang-core 服务。复制以下命令中的示例地址，换成自己的开发服务。

```powershell
pnpm install --frozen-lockfile
$env:VITE_CORE_PROXY_TARGET = 'http://127.0.0.1:8080'
pnpm dev
```

在浏览器打开 Vite 显示的 localhost 地址。Studio 默认从同源的 `/v1` 和 `/mcp` 访问 core。正式站点应使用 HTTPS，由反向代理将两个路径交给 core，网页使用其签发的 HttpOnly 会话 Cookie。

## 检查与构建

```sh
pnpm lint
pnpm test
pnpm build
```

构建默认输出到 `dist`，可用 `VITE_BUILD_OUT_DIR` 指定目录，用 `VITE_BASE_PATH` 指定站点基础路径。构建包含供核对部署版本的 `version.json`。仓库包含已生成的接口类型，更新时运行 `pnpm generate:core-schema`，也可以传入本地 OpenAPI 文件。

每个 PR 和 main 提交都运行校验并生成静态产物。启用 CD 后，main 的产物通过 SSH 部署，由 Caddy 提供网页及同源 API。[部署说明](docs/studio-deployment.md)

## 账号与迁移

在「个人设置」管理验证码登录、已关联方式和小程序绑定码。首次创建 MCP 令牌时复制并妥善保存，授予写权限的令牌可以记账。旧浏览器用户可在设置中预览本地账本，备份、核对目标账号及逐项结果后再导入。[网页工作台规格](docs/studio-core.md)

## 来源与许可证

本项目基于「小胡养基」的开源代码与界面设计继续开发，沿用 GPL-3.0。感谢原作者及社区贡献者。[原项目](https://github.com/SurpassHR/fund-manager) · [许可证](LICENSE)
