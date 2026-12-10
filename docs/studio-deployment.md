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
## GitHub 账户关联

生产网页从 `https://bafang.xmxit.cn/` 发起授权。GitHub OAuth App 的 Authorization callback URL 和 core 的 `GITHUB_CALLBACK_URL` 需同时使用 `https://bafang.xmxit.cn/v1/auth/github/callback`，让回调能读取发起授权时的浏览器会话。core 的 `GITHUB_LOGIN_REDIRECT_URL` 使用网页首页 `https://bafang.xmxit.cn/`。个人设置发起的关联会返回设置页并重新读取登录方式。小程序继续使用自己的 API 域名。

修改域名时，同时核对 GitHub 应用登记和 core 的两项配置。分别从登录页和已登录账户的个人设置完成一次授权，检查最终页面和实际关联状态。
