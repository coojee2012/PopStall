# 闪摊界面设计系统

这份文档是前端界面的单一视觉契约。桌面和 Android 共用同一套 React 组件、同一套 token 与同一套响应式规则；差异只来自视口宽度、指针类型和平台能力，不来自另一份界面代码。

## 视觉性格

闪摊是安静、可信赖的本地摊位，不是消费主义仪表盘。整体是纸墨底色、暖灰分隔、克制的赭石和松绿语义色；标题少量使用衬线字体，正文保持紧凑而清晰。桌面可以信息密集，手机必须把核心动作放在拇指可达区域。

## 颜色语义

保留现有 `@theme` token，不重命名：

- `--color-paper` / `--color-card` / `--color-sidebar`：页面、卡片、侧栏表面。
- `--color-ink` / `--color-muted` / `--color-soft`：主文字、次级说明、弱化信息。
- `--color-line` / `--color-line-strong`：分隔与描边。
- `--color-ember` / `--color-ember-dark`：主行动、危险与强调。
- `--color-pine` / `--color-moss`：在线、成功、健康状态。
- `--color-clay`：警示与提示底色。

当前仅支持浅色主题；不跟随系统深色模式。

## 排版与节奏

- 正文使用 `--font-sans`，标题和少数品牌文字使用 `--font-serif`。
- 新增 fluid token：`--ds-text-caption`、`--ds-text-body`、`--ds-text-title`、`--ds-text-display`。新代码优先使用它们，不再新增 `text-[10px]` 这类极细字号。
- 间距使用 `--ds-space-*`；圆角使用 `--ds-radius-*`；阴影使用 `--ds-shadow-*`；层级使用 `--ds-z-*`。
- 中文与英文切换时不得因固定宽度裁切；长文本用 `title` 加 `truncate-reveal` 的展开模式。

## 响应式规则

- `<640px`：手机。主导航在底部，卡片单列，右栏内容进入主内容流，表单单列，弹窗接近底部抽屉。
- `640-1279px`：平板/窄桌面。卡片两列，侧栏可折叠或按内容需要出现。
- `>=1280px`：桌面。左侧导航、主内容网格、右侧辅助栏同时出现。
- 所有布局使用 `dvh` 回退，不使用裸 `h-screen w-screen` 作为唯一高度来源。
- 手机必须处理 `env(safe-area-inset-*)`；顶栏、底栏、toast、输入区都不能被系统栏或手势条遮挡。

## 交互与触达

- `.min-touch` 在粗指针设备上保证至少 `44×44`；精细指针下保持桌面密度。
- 主要操作不能只靠 `hover` 显示。`group-hover` 只能做增强，不能隐藏关键动作。
- 所有可聚焦元素使用 `.focus-ring`。
- 弹窗同时支持 Escape、点击/触摸遮罩和显式关闭按钮；不能用 `onMouseDown` 作为唯一关闭方式。
- `autoFocus` 在粗指针设备上跳过，避免键盘立刻弹出遮挡内容。
- 横向滚动区域使用 `.scrollbar-none`，但必须保留键盘可达性与可见的滚动提示。

## 共享工具类

这些类由 `src/index.css` 提供，改造代码必须直接使用：

- `.min-touch`：触达区下限。
- `.safe-top` / `.safe-bottom` / `.safe-inline`：安全区内边距。
- `.surface-panel` / `.surface-raised`：卡片与浮层表面。
- `.focus-ring`：统一键盘焦点。
- `.scrollbar-none`：隐藏滚动条但保留滚动。
- `.truncate-reveal`：默认截断，聚焦或悬停展开。
- `.no-select`：防止文本选中。

## 组件约定

- `Button`、`Card`、`Textarea`、`ToastHost` 是基础原语；保持 CVA / `cn()` 模式，不引入新 UI 依赖。
- `AppShell` / `DeskPane` 是唯一外壳契约，页面状态由 `App.tsx` 注入。
- 平台判断使用 `usePlatform()` 返回 `android | desktop | browser`；不要用 `isTauri()` 直接代表桌面。
- Stage 内容层的视觉语言必须与 React 外壳一致；Android 原生 StageActivity 只负责承载 WebView，不另起一套样式。
- Layout: <md: immersive full-height reader — lightweight top bar, left TOC drawer, bottom settings bar, bottom prev/next pager, single scrolling article at min(22em, 100%-2rem); >=md: two-column split with searchable catalogue left and reading detail right; no second title header on desktop because native StageChrome owns it.

## 禁止事项

- 不再复制一套 HTML/CSS 给移动端。
- 不使用 `as any`、`@ts-ignore`、`@ts-expect-error`。
- 不为桌面和手机分别维护不同业务组件。
- 不用固定 `w-72`、`w-56`、`h-12` 等硬尺寸承载会因语言切换而变长的内容。
- 不把 helper 路径伪装成直连，也不在 UI 文案里弱化其不可信属性。
