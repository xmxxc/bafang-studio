# 网页版验证与静态发布

每次 PR 和 main 推送都会运行 ESLint、Vitest、TypeScript 检查及 Vite 构建。下载 Actions 的 studio 产物即可核验该提交的静态文件。仓库 main 的必需状态检查名称为「校验与构建」。

启用生产发布时，预先在 VPS 创建 /srv/bafang-studio，让专用 SSH 用户拥有该目录的写权限，并让 Caddy 可读取。仓库需配置 DEPLOY_SSH_HOST、DEPLOY_SSH_USER、DEPLOY_SSH_KEY、DEPLOY_SSH_KNOWN_HOSTS，可选 DEPLOY_SSH_PORT。主机公钥通过独立可信渠道核实；这些值只供部署作业使用。仓库变量 CD_ENABLED=true 时，main 验证成功后通过 SSH 传送同次构建产物。VPS 上需要 GNU tar、coreutils 和 sh。

网页与 API 使用同一 HTTPS 站点，便于浏览器携带安全会话 Cookie。站点的 Caddy 配置示例如下，站点地址和上游由部署方提供。

```caddyfile
{$STUDIO_SITE} {
    @api path /v1/* /mcp /mcp/*
    handle @api {
        reverse_proxy {$CORE_UPSTREAM}
    }
    handle {
        root * /srv/bafang-studio/current
        try_files {path} /index.html
        file_server
    }
}
```

每次成功部署在 releases 下留下独立目录，current 指向当前版本。解包失败会保留正在提供服务的版本。在测试机可将构建目录打包，经标准输入交给激活脚本，设置 STUDIO_RELEASE_ROOT 为测试站专用目录。验收时分别查看首页静态资源和同源 /v1/health。回滚时选择已验证的历史目录，创建指向它的临时符号链接，再用 mv -Tf 将临时链接替换 current。
