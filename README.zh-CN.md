# PopStall 闪摊

简体中文 · [English](README.md)

<p align="center">
  <img src="src-tauri/icons/icon.png" alt="PopStall 图标" width="160">
</p>

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Version: 0.1.0](https://img.shields.io/badge/version-0.1.0-orange.svg)](package.json)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19.0-brightgreen.svg)](package.json)
![Platforms](https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android-lightgrey.svg)

**分享文件夹，而不是架设服务器。** PopStall（闪摊）是一个基于 Tauri 的跨平台点对点本地文件夹分享工具。发布端把目录开成一个“摊位”并生成 iroh 分享码；访问端通过回环代理，在没有 Tauri 权限的独立 WebView 中打开这个摊位。文件数据经由 iroh QUIC 传输，PopStall 不运营任何用于托管这些文件的服务器。

## 为什么选择 PopStall

- **没有托管内容后端。** 发布端用 axum 在 `127.0.0.1` 本地托管文件夹，访问端通过 iroh 隧道访问。
- **为真实网络设计。** 连接优先走直连，其次走 iroh relay；只有面对多层局域网、NAT 或 CGNAT 且前两者不可用时，才考虑可选的 helper 中继。
- **诚实呈现信任关系。** helper 有用但不可信。界面不会把它伪装成直连，helper 桥接的流会用 AES-256-GCM 做端到端封装。
- **内容可校验。** 发布文件带 BLAKE3 摘要。访问端在缓存或播放前校验，包括媒体分片校验与 Merkle proof 校验。
- **以阅读体验为中心。** 图片、音乐、视频、小说、文档和普通网站都有专注的阅读界面，并支持日间、浅绿、夜间三种纸张模式。
- **桌面端与 Android 共用一套代码。** React 界面和状态逻辑共享，通过响应式断点适配布局；Android 使用 SAF 选择文件夹。
- **默认双语。** 中文和英文根据操作系统语言自动选择，用户也可以手动切换。

## 功能

### 开摊与发现

- 把任意本地文件夹变成摊位，复制 `EndpointTicket` 分享码。
- 通过 gossip 与 pkarr HTTP 公告在广场发现正在营业的摊子和 helper。
- 没有公告发布密钥时降级为只读发现；外部发现服务不可用时，已建立的加密会话仍然继续。
- 分享码会在可用时等待中继地址写入票据；没有中继地址时，访问端按节点身份重新查找发布端。

### 访客隔离

- 访客页面运行在独立的 `stage-*` WebView 中，该 WebView 不匹配任何 Tauri capability。
- 回环代理绑定 `127.0.0.1`，并执行路径校验、受限主机、导航规则和 CSP。
- 隔离脚本会移除 stage WebView 中的 Tauri 内部对象。

### 网络路径透明

- 路由状态会显示直连、relay 或 helper 路径，以及摘要校验、重试次数和降级状态。
- 端口映射默认关闭；显式开启后按 PCP → NAT-PMP → UPnP 探测，映射失败则回退到 relay。
- helper 会话有每会话带宽预算。helper 看不到正文，只能看到桥接连接所需的路由元数据。

### 完整性与媒体

- 发布文件生成 BLAKE3 全文摘要。
- 打包进应用的静态资源不会被伪造文件摘要。
- 音频和视频按文件单独传输，字节到达时可以边写临时文件边播放；同时使用短 Range 分片、`Content-Range` 校验和 Merkle proof 做范围校验。
- 摘要或范围校验失败时，会丢弃坏缓存数据并重试该 Range。

### 阅读与界面

- 摊位类型：`music`、`image`、`video`、`novel`、`document`、`site`、`app`。
- 图片支持灯箱、缩放和拖拽；音乐播放器不自动出声；视频列表支持 Range/blob 播放。
- 小说分页兼容常见编码，并保存阅读位置与纸张模式。
- 桌面端保留侧边栏，手机保留底部导航；安全区、触控目标、焦点状态和国际化文本扩展都在共享 UI 中处理。

## 快速开始

PopStall 是 Tauri 应用，不是浏览器应用。**不要在浏览器打开 Vite 开发地址**——选择文件夹需要 Tauri 权限，在浏览器中会失败。

环境要求：

- Node.js `>=20.19.0`，`.nvmrc` 固定为 `22`。
- Rust stable，以及 [Tauri 2](https://v2.tauri.app/start/prerequisites/) 的平台依赖。
- 只有构建 Android 时才需要 Android SDK。
- Android 后处理脚本需要 Python `>=3.10`。

```bash
nvm use 22
npm install
npm run tauri dev
```

`npm run dev` 只启动 Vite 前端；真正使用应用请运行 `npm run tauri dev`。

试玩方式：

1. 在第一个客户端选择 `examples/hello-stall`，开张后复制分享码。
2. 在另一个客户端把分享码粘贴到访问面板。同一台电脑开两个进程也可以。
3. 或者打开广场，从发现的摊位进入。

首次打开摊位时，应用会在系统应用数据目录写入 `endpoint.key`（Unix 权限 `0600`）。这是节点身份，**不要提交到仓库**。

## 构建与打包

前端和访客阅读器 bundle：

```bash
npm run build
npm run build:reader
```

`npm run build` 会执行 TypeScript 检查、构建前端并写入 `dist/`。`npm run build:reader` 会把访客阅读器构建到 `.reader-build/`，再复制到 `src-tauri/src/server/exhibit.bundle.html`。生成的 bundle 是受版本控制的文件，阅读器资源变化时应随同一次提交更新。

桌面安装包：

```bash
npm run package
```

产物：

- macOS：`src-tauri/target/release/bundle/macos/PopStall.app`
- Linux：生成的 `.AppImage`
- Windows：使用下面的完整脚本，或运行 `npm run package:windows`

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1
```

Windows 脚本会在需要时安装 Node LTS、Rustup stable MSVC 和 Visual Studio 构建工具。安装包写入 `src-tauri\target\release\bundle\nsis\`，免安装程序是 `src-tauri\target\release\popstall.exe`。Windows 11 已自带 WebView2。

## Android

```bash
npm run android:init
npm run android:dev
npm run android:build
```

`npm run android:init` 会执行 `tauri android init`，然后应用 `scripts/android-post-init.py` 中的仓库补丁。签名发布构建需要设置 `POPSTALL_ANDROID_KEYSTORE`、`POPSTALL_ANDROID_KEY_ALIAS`、`POPSTALL_ANDROID_KEY_PASSWORD` 和 `POPSTALL_ANDROID_KEYSTORE_PASSWORD`。未签名 APK 无法安装。

Android 与桌面端共用 UI 代码。平台差异留在边界处：Android 使用 `pick_saf_folder`，桌面端使用 Tauri 目录对话框，Tauri capability 只授予 `main` WebView。

## 校验

仓库目前没有专门的 npm `test` 或 `lint` 脚本。TypeScript 检查包含在 `npm run build` 中；Vitest 测试和 Rust 单元测试直接运行：

```bash
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
```

可选的 UI 检查：

```bash
npm run doctor
npx react-doctor@latest --verbose --scope changed
```

提交 PR 前请再运行 `git diff --check`，并确认两种语言的 README 内容仍然一致。

## 工作原理

```mermaid
flowchart LR
  H[发布端] -->|axum 127.0.0.1| F[本地文件夹]
  H -->|iroh QUIC<br/>ALPN popstall/http/1| V[访问端]
  V --> P[访客回环代理]
  P --> W[隔离的 stage WebView]
  V --> D[广场 gossip + pkarr]
  V -. 优先 .-> R[iroh relay]
  V -. 回退 .-> X[不可信 helper<br/>AES-GCM 封装]
```

1. 发布端扫描本地文件夹，建立摘要索引，并在随机回环端口提供文件。
2. iroh endpoint 使用 ALPN `popstall/http/1` 发布摊位并生成分享码。
3. 访问端启动自己的回环代理，在没有 capability 的 WebView 中打开访客页面。
4. 页面请求被封装后通过 iroh 发送到发布端。媒体请求走专门路径，在临时文件写入过程中同步校验范围。
5. 当直连和 relay 都失败时，可以由 helper 桥接流。helper 路径用一次性 X25519 会话封装，并绑定到持久 Ed25519 身份，因此 helper 无法读取正文。

运行限制：每个摊位 20 个访客，每个连接 32 条并发流，8 MiB/s 下行预算，路径长度 4096 字节，响应上限 128 MiB，媒体上限 32 GiB，请求体上限 1 MiB。

## 架构

| 层 | 主要代码 | 职责 |
| --- | --- | --- |
| UI 与状态 | `src/` | 工作台、广场、路由状态、helper 面板、stage chrome、双语界面 |
| 访客阅读器 | `src/reader/` | 打包后的图库、音视频、小说、文档与网站视图 |
| Tauri 命令 | `src-tauri/src/commands.rs`、`src-tauri/src/state.rs` | 发布/舞台/访问编排与会话生命周期 |
| P2P | `src-tauri/src/p2p/` | iroh endpoint、ALPN 协议、广场、helper、身份、完整性、封装流 |
| 访客代理 | `src-tauri/src/proxy/` | 回环 HTTP 代理、媒体传输、导航与 CSP 边界 |
| 本地服务 | `src-tauri/src/server/` | axum 文件夹托管、目录、生成的阅读器 bundle、缩略图 |
| 安全 | `src-tauri/src/security/` | 路径校验、SSRF/导航规则、带宽预算、访客限制 |

更多细节见[架构说明](docs/ARCHITECTURE.md)和 [IPC 契约](docs/IPC_CONTRACT.md)。

## 项目结构

```text
src/                         桌面端/Android 共用 React 应用
src/reader/                  打包后的访客阅读器
src/i18n/                    中英文词典与语言切换
src-tauri/src/               Rust 后端
src-tauri/src/p2p/           iroh 网络、helper、广场、完整性、封装流
src-tauri/src/proxy/         访客代理与媒体传输
src-tauri/src/server/        本地文件夹托管与生成的 bundle
src-tauri/src/security/      路径、导航与带宽边界
src-tauri/capabilities/      仅授予 main WebView 的 Tauri capabilities
scripts/                     打包与 Android 补丁脚本
docs/                        架构、IPC 与开发计划
examples/hello-stall/        首次试用的小型示例摊位
```

## 参与贡献

欢迎在 [github.com/coojee2012/PopStall](https://github.com/coojee2012/PopStall) 提交 issue 和 pull request。

- 桌面端和 Android 保持共享组件与状态；用响应式断点适配，不要按平台拆出两套实现。
- 新增 UI 文案时同时更新中英文词典，让应用根据系统语言自动选择。
- 不要把 helper 路径伪装成直连，也不要削弱它的不可信属性。
- 不要提交 `endpoint.key`、keystore、生成的节点数据或调试产物。
- 修改阅读器资源后重新生成 `src-tauri/src/server/exhibit.bundle.html`。
- 运行上面的校验命令，并保持本文档与 [README.md](README.md) 内容同步。

更多背景：[设计系统](DESIGN.md)、[项目计划](PROJECT_PLAN.md)、[热更新计划](docs/HOT_UPDATE_PLAN.md)（仅计划）、[bootstrap node 占位说明](bootstrap-node/README.md)和[模板占位说明](templates/README.md)。

## 许可证

Apache License 2.0，详见 [LICENSE](LICENSE)。
