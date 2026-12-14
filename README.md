# ✦ 浮光绘卷 · Lumina Canvas

专为 **SillyTavern（酒馆）** 原创打造的沉浸式剧情自动配图与生图管理扩展插件（100% 纯原生 ES Module 构建，MIT 开源协议，支持公开 GitHub 一键安装与自动更新）。

---

## ✨ 核心功能

1. **聊天剧情原地自动配图（无感嵌图 + 无损重绘）**
   - 自动通过 `setExtensionPrompt` 向酒馆聊天大模型注入出图规范，无需手动修改角色卡即可引导 AI 输出 `[img: ...]` 画面标签（同时兼容 `[image: ...]`、`<pic>...</pic>`、`<img_prompt>...</img_prompt>`）。
   - 异步队列并发请求生图，在消息段落内原地显示流光加载态并替换为高清插图。
   - **无损重绘**：点击「🔄 再绘一张」或「✏️ 微调」时，原图将一直保留显示直到新图生成完毕，绝不留空白破洞。
   - **零重复扣费缓存**：生成的插图与消息槽位持久化保存在浏览器本地 `IndexedDB` 中，刷新网页或切换聊天秒级回显，不会重复请求 API。

2. **角色专属外貌锁（防换脸）**
   - 支持按角色名独立保存固定外貌 Tag（发色、瞳色、服装）与专属画风覆盖，每次生图自动与全局画风及当前剧情动作拼接，并提供「🪄 从角色卡提取建议词」。

3. **可拖拽「浮光悬浮球」+ 四分页「生图工坊」**
   - **🎨 独立工坊**：脱离聊天单独测试文生图提示词与竖版/方形/横版 CG 比例；
   - **👤 角色外貌锁**：一键管理各角色固定人设外观；
   - **🖼️ 浮光画廊**：瀑布流浏览、复制提示词、放大与下载全部历史画作；
   - **⚙️ 接口与主题**：内置 **曜石流金 / 绯樱雾璃 / 天青水墨 / 霓虹星枢** 四套实时切换主题。

4. **四大主流生图接口开箱即用**
   - **OpenAI 标准生图 (`/v1/images/generations`)**：通吃硅基流动 (SiliconFlow)、FLUX / DALL·E / Kolors 等标准生图中转站；
   - **OpenAI 对话式生图 (`/v1/chat/completions`)**：兼容各类 MJ / GPT-4o-image / Gemini Imagen 对话格式中转接口；
   - **HuggingFace Inference API**：填 `hf_...` Token 即可调用 `black-forest-labs/FLUX.1-schnell` 等模型；
   - **本地 Stable Diffusion WebUI / Forge (`127.0.0.1:7860`)**：本地显卡直连 `/sdapi/v1/txt2img`。

---

## 🚀 在 SillyTavern 中一键安装

1. 打开 SillyTavern 网页 → 点击顶部 **「扩展 (Extensions)」** 图标 → **「安装扩展 (Install Extension)」**。
2. 粘贴以下 GitHub 仓库地址并确认安装：
   ```text
   https://github.com/Yanbing-Luan/st-lumina-canvas
   ```
3. 刷新 SillyTavern 网页，即可在屏幕右下角看到 **✦ 浮光悬浮球**（可拖拽移动），并在每条聊天消息栏看到 **「✦ 绘卷」** 一键配图按钮！

---

## 🧪 不开酒馆也能在浏览器直接预览调试

在项目根目录启动任意静态文件服务即可在浏览器中直接体验 `preview.html` 沙盒：

```powershell
python -m http.server 8765 --directory "C:\Users\LiWenxin\.gemini\antigravity\scratch\st-lumina-canvas"
```

然后在浏览器打开 `http://127.0.0.1:8765/preview.html` 即可测试全部主题、角色新消息原地配图、工坊与真实 API 连通性。

---

## 🔧 二次定制提示（预置自有默认 API 中转站）

如果你想将默认 API 地址预置为你自己的中转服务：
只需打开 `src/store.js` 与 `src/api.js`，修改 `DEFAULT_SETTINGS.apiBaseUrl` / `DEFAULT_SETTINGS.modelName` 即可。
