# 树洞 V2.0

一个使用 Node.js 原生 HTTP 服务与 SQLite 实现的匿名留言板。项目没有第三方运行时依赖，包含点赞、输入校验、情绪筛选、深浅色模式、IP 属地和公网访问支持。

## 启动

要求 Node.js 22.13 或更高版本。Windows 下可以直接双击 `start-local.cmd`，也可以在终端执行：

```powershell
node server.js
```

默认访问地址：

```text
http://localhost:3000/249210319/
```

根路径 `/` 会自动跳转到学号路径。首次启动时会在 `data/tree-hole.db` 创建数据库，并写入 5 条留言作为页面与省份字段的展示示例。

## 学号路径

默认学号是 `249210319`。需要临时覆盖时，可以在启动前设置环境变量：

```powershell
$env:STUDENT_ID = "2024xxxx"
node server.js
```

访问路径会变成 `http://localhost:3000/2024xxxx/`，页面内的 API、样式与静态资源也会自动使用同一前缀。

## 数据与接口

- `GET /<学号>/api/posts`：读取留言与统计。
- `POST /<学号>/api/posts`：发布留言。
- `POST /<学号>/api/posts/:id/like`：给指定留言点赞，返回最新点赞数。
- `GET /healthz`：部署平台健康检查。

数据库表 `posts` 包含 `likes`、`emotion`、`ip_address`、`ip_province`、`ip_masked` 和 `created_at` 等字段。已有旧表也支持自动增加缺失字段。

## IP 属地

新留言会从 `X-Forwarded-For`、`X-Real-IP`、`CF-Connecting-IP` 或连接地址中读取访问者 IP，并通过公共 IP 属地服务查询省份。页面只展示省份和脱敏 IP，完整 IP 保存在本地数据库中，不通过前端 API 返回。

本地 `localhost` 留言会显示为“本地网络”。使用 ngrok、Cloudflare Tunnel 或其他反向代理公开访问后，真实访客会显示对应省份。项目内置的 5 条留言仅用于界面和省份字段演示，不冒充真实同学留言。

关闭联网属地查询：

```powershell
$env:GEO_LOOKUP = "off"
node server.js
```

## 公网访问

当前固定公网地址：

```text
https://treehole249210319x7k2.loca.lt/249210319/
```

如果出现 `Bad Gateway`，通常表示本地 Node.js 服务或公网隧道已经停止。Windows 下直接双击 `start-public.cmd` 即可启动服务并自动重连隧道。

也可以手动使用隧道工具。本地服务启动后：

```powershell
ngrok http 3000
```

如果尚未安装 ngrok，也可以使用：

```powershell
npx.cmd -y localtunnel --port 3000
```

把隧道给出的公网域名加上学号路径即可访问。部署到 Render、Railway 等平台时，将 `STUDENT_ID` 设置为学号，并把启动命令设为 `node server.js`。

## 目录

```text
public/          前端页面、样式、脚本与头图
src/config.js    学号、端口和数据库配置
src/db.js        数据结构、迁移、校验和查询
src/geo.js       IP 获取、脱敏与省份查询
server.js        HTTP 路由、API 和静态文件服务
data/            首次启动后生成的 SQLite 数据库
```

## 说明

- 点赞不绑定账号，每次点击都会写入数据库并即时更新数字。
- 留言正文使用纯文本渲染，避免脚本注入。
- 内容与匿名代号都会在前端和后端分别校验。
- 页面头图保存在 `public/assets/forest-mist.jpg`，来自 Unsplash。
