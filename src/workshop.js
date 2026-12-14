/**
 * Lumina Canvas (浮光绘卷) — Draggable Floating Orb, 4-Tab Workshop Modal & SillyTavern Drawer
 */

import { PROVIDER_PRESETS, generateImage, testApiConnection } from './api.js';
import {
    assembleFinalPrompts,
    suggestAppearanceFromDescription,
    syncExtensionPromptInjection,
} from './prompt.js';
import {
    enqueueGenerationTask,
    escapeHtml,
    openImageLightbox,
    scanAllVisibleChatMessages,
    subscribeQueueStatus,
    triggerDownloadImage,
} from './renderer.js';
import {
    DEFAULT_INJECT_RULE,
    STYLE_PRESETS,
    clearGalleryVault,
    deleteGalleryIllustration,
    getActiveCharacterInfo,
    getSettings,
    listGalleryIllustrations,
    saveIllustrationToVault,
    saveSettings,
} from './store.js';

const THEMES = [
    { id: 'obsidian', name: '曜石流金', desc: '暗金微光 · 沉浸剧场' },
    { id: 'sakura', name: '绯樱雾璃', desc: '柔粉毛玻璃 · 恋爱轻小说' },
    { id: 'celadon', name: '天青水墨', desc: '古风青瓷 · 仙侠绘卷' },
    { id: 'cyber', name: '霓虹星枢', desc: '赛博青紫 · 科幻未来' },
];

export function applyThemeAttribute() {
    const theme = getSettings().theme || 'obsidian';
    document.documentElement.setAttribute('data-lumina-theme', theme);
}

// ============================================================================
// 1. Draggable Edge Floating Orb (浮光球)
// ============================================================================

export function mountFloatingOrb() {
    if (document.getElementById('lumina-floating-orb')) return;

    const settings = getSettings();
    const orb = document.createElement('div');
    orb.id = 'lumina-floating-orb';
    orb.className = 'lumina-floating-orb';
    orb.style.right = `${settings.orbPosition?.right ?? 22}px`;
    orb.style.bottom = `${settings.orbPosition?.bottom ?? 96}px`;
    if (!settings.showFloatingOrb) orb.style.display = 'none';

    orb.innerHTML = `
        <div class="lumina-orb-core" title="打开浮光绘卷工坊（可拖拽移动）">
            <span class="lumina-orb-icon">✦</span>
            <span class="lumina-orb-badge" hidden>0</span>
        </div>
    `;

    document.body.appendChild(orb);

    subscribeQueueStatus((count) => {
        const badge = orb.querySelector('.lumina-orb-badge');
        if (!badge) return;
        if (count > 0) {
            badge.textContent = String(count);
            badge.hidden = false;
            orb.classList.add('is-busy');
        } else {
            badge.hidden = true;
            orb.classList.remove('is-busy');
        }
    });

    // Pointer drag vs click detection
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origRight = 0;
    let origBottom = 0;

    orb.addEventListener('pointerdown', (e) => {
        dragging = true;
        moved = false;
        startX = e.clientX;
        startY = e.clientY;
        origRight = parseFloat(orb.style.right) || 22;
        origBottom = parseFloat(orb.style.bottom) || 96;
        orb.setPointerCapture(e.pointerId);
    });

    orb.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
        if (!moved) return;

        const nextRight = Math.max(8, Math.min(window.innerWidth - 64, origRight - dx));
        const nextBottom = Math.max(8, Math.min(window.innerHeight - 64, origBottom - dy));
        orb.style.right = `${Math.round(nextRight)}px`;
        orb.style.bottom = `${Math.round(nextBottom)}px`;
    });

    orb.addEventListener('pointerup', (e) => {
        if (!dragging) return;
        dragging = false;
        orb.releasePointerCapture(e.pointerId);
        if (moved) {
            const s = getSettings();
            s.orbPosition = {
                right: parseInt(orb.style.right, 10) || 22,
                bottom: parseInt(orb.style.bottom, 10) || 96,
            };
            saveSettings();
        } else {
            openWorkshopModal('studio');
        }
    });
}

// ============================================================================
// 2. SillyTavern Extensions Panel Native Drawer (#extensions_settings2)
// ============================================================================

export function mountSillyTavernSettingsDrawer() {
    if (document.getElementById('lumina-st-drawer')) return;
    const host =
        document.getElementById('extensions_settings2') ||
        document.getElementById('extensions_settings') ||
        document.getElementById('lumina-preview-drawer-host');
    if (!host) return;

    const settings = getSettings();
    const wrapper = document.createElement('div');
    wrapper.id = 'lumina-st-drawer';
    wrapper.className = 'inline-drawer lumina-st-drawer';
    wrapper.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>✦ 浮光绘卷 · Lumina Canvas</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content lumina-drawer-body">
            <label class="lumina-check-row">
                <input type="checkbox" id="lumina-chk-enabled" ${settings.enabled ? 'checked' : ''} />
                <span>启用浮光绘卷插件</span>
            </label>
            <label class="lumina-check-row">
                <input type="checkbox" id="lumina-chk-autogen" ${settings.autoGenerateInChat ? 'checked' : ''} />
                <span>剧情出现标签时自动原地出图（关闭则显示手动按钮）</span>
            </label>
            <label class="lumina-check-row">
                <input type="checkbox" id="lumina-chk-orb" ${settings.showFloatingOrb ? 'checked' : ''} />
                <span>显示桌面边缘「浮光悬浮球」</span>
            </label>
            <div class="lumina-drawer-btns">
                <button type="button" class="lumina-btn lumina-btn-primary" id="lumina-btn-open-workshop">🎨 打开生图工坊与画廊</button>
                <button type="button" class="lumina-btn" id="lumina-btn-open-api">⚙️ 配置绘图 API</button>
            </div>
        </div>
    `;

    host.appendChild(wrapper);

    wrapper.querySelector('#lumina-chk-enabled')?.addEventListener('change', (e) => {
        getSettings().enabled = e.target.checked;
        saveSettings();
        syncExtensionPromptInjection();
        if (e.target.checked) scanAllVisibleChatMessages();
    });

    wrapper.querySelector('#lumina-chk-autogen')?.addEventListener('change', (e) => {
        getSettings().autoGenerateInChat = e.target.checked;
        saveSettings();
    });

    wrapper.querySelector('#lumina-chk-orb')?.addEventListener('change', (e) => {
        getSettings().showFloatingOrb = e.target.checked;
        saveSettings();
        const orb = document.getElementById('lumina-floating-orb');
        if (orb) orb.style.display = e.target.checked ? '' : 'none';
    });

    wrapper.querySelector('#lumina-btn-open-workshop')?.addEventListener('click', () => openWorkshopModal('studio'));
    wrapper.querySelector('#lumina-btn-open-api')?.addEventListener('click', () => openWorkshopModal('settings'));
}

// ============================================================================
// 3. Full 4-Tab "浮光生图工坊" Modal
// ============================================================================

export function openWorkshopModal(initialTab = 'studio') {
    let modal = document.getElementById('lumina-workshop-modal');
    if (!modal) {
        modal = createWorkshopModalDOM();
        document.body.appendChild(modal);
    }
    modal.classList.add('active');
    switchWorkshopTab(modal, initialTab);
}

window.addEventListener('lumina:open-workshop', (ev) => {
    openWorkshopModal(ev.detail?.tab || 'studio');
});

function createWorkshopModalDOM() {
    const modal = document.createElement('div');
    modal.id = 'lumina-workshop-modal';
    modal.className = 'lumina-modal-backdrop';

    modal.innerHTML = `
        <div class="lumina-modal-window" role="dialog" aria-label="浮光绘卷工坊">
            <header class="lumina-modal-header">
                <div class="lumina-brand">
                    <span class="lumina-brand-mark">✦</span>
                    <div>
                        <div class="lumina-brand-title">浮光绘卷 · Lumina Canvas</div>
                        <div class="lumina-brand-sub">SillyTavern 剧情沉浸配图与独立生图工坊</div>
                    </div>
                </div>
                <nav class="lumina-tabs">
                    <button type="button" class="lumina-tab-btn active" data-tab="studio">🎨 独立工坊</button>
                    <button type="button" class="lumina-tab-btn" data-tab="charlock">👤 角色外貌锁</button>
                    <button type="button" class="lumina-tab-btn" data-tab="gallery">🖼️ 浮光画廊</button>
                    <button type="button" class="lumina-tab-btn" data-tab="settings">⚙️ 接口与主题</button>
                </nav>
                <button type="button" class="lumina-modal-close" title="关闭">✕</button>
            </header>
            <main class="lumina-modal-body"></main>
        </div>
    `;

    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('.lumina-modal-close')) {
            modal.classList.remove('active');
            return;
        }
        const tabBtn = e.target.closest('.lumina-tab-btn');
        if (tabBtn) {
            switchWorkshopTab(modal, tabBtn.getAttribute('data-tab'));
        }
    });

    return modal;
}

function switchWorkshopTab(modal, tabId) {
    modal.querySelectorAll('.lumina-tab-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
    });
    const body = modal.querySelector('.lumina-modal-body');
    if (!body) return;

    if (tabId === 'studio') renderStudioTab(body);
    else if (tabId === 'charlock') renderCharacterLockTab(body);
    else if (tabId === 'gallery') renderGalleryTab(body);
    else renderSettingsTab(body);
}

// --- Tab 1: Standalone Studio (独立生图工坊) ---
function renderStudioTab(container) {
    const cfg = getSettings();
    const charInfo = getActiveCharacterInfo();

    container.innerHTML = `
        <div class="lumina-studio-grid">
            <div class="lumina-panel">
                <div class="lumina-field">
                    <label>画面描述词（支持英文 Tag 或自然语言描述）</label>
                    <textarea id="lumina-studio-prompt" class="lumina-input" rows="4" placeholder="例如：1girl, silver hair, reading an ancient book by candlelight, gothic library, warm cinematic lighting"></textarea>
                </div>
                <div class="lumina-row-2">
                    <div class="lumina-field">
                        <label>画幅比例</label>
                        <select id="lumina-studio-size" class="lumina-input">
                            <option value="832x1216" ${cfg.imageSize === '832x1216' ? 'selected' : ''}>竖版立绘 (832 × 1216)</option>
                            <option value="1024x1024" ${cfg.imageSize === '1024x1024' ? 'selected' : ''}>方形特写 (1024 × 1024)</option>
                            <option value="1216x832" ${cfg.imageSize === '1216x832' ? 'selected' : ''}>横版剧场 CG (1216 × 832)</option>
                            <option value="512x768" ${cfg.imageSize === '512x768' ? 'selected' : ''}>轻量快速预览 (512 × 768)</option>
                        </select>
                    </div>
                    <div class="lumina-field">
                        <label>附加当前角色外貌锁</label>
                        <label class="lumina-check-row lumina-box-check">
                            <input type="checkbox" id="lumina-studio-uselock" checked />
                            <span>叠加「${escapeHtml(charInfo.name)}」外貌词与全局画风</span>
                        </label>
                    </div>
                </div>
                <div class="lumina-field">
                    <label>负面提示词（Negative Prompt）</label>
                    <input type="text" id="lumina-studio-neg" class="lumina-input" value="${escapeHtml(cfg.globalNegativePrompt)}" />
                </div>
                <div class="lumina-action-bar">
                    <button type="button" id="lumina-studio-run" class="lumina-btn lumina-btn-primary lumina-btn-lg">✨ 立即凝绘画面</button>
                    <span id="lumina-studio-status" class="lumina-status-text">当前模型：${escapeHtml(cfg.modelName || '未配置')}</span>
                </div>
            </div>
            <div class="lumina-panel lumina-studio-preview" id="lumina-studio-result">
                <div class="lumina-empty-hint">
                    <div class="lumina-empty-icon">✦</div>
                    <div>在左侧输入提示词即可独立试画，生成的画作会自动收入「浮光画廊」</div>
                </div>
            </div>
        </div>
    `;

    const runBtn = container.querySelector('#lumina-studio-run');
    const statusEl = container.querySelector('#lumina-studio-status');
    const resBox = container.querySelector('#lumina-studio-result');

    runBtn?.addEventListener('click', async () => {
        const rawScene = container.querySelector('#lumina-studio-prompt')?.value?.trim();
        if (!rawScene) {
            statusEl.textContent = '⚠️ 请先输入画面提示词';
            return;
        }
        const size = container.querySelector('#lumina-studio-size')?.value || cfg.imageSize;
        const useLock = container.querySelector('#lumina-studio-uselock')?.checked;
        const neg = container.querySelector('#lumina-studio-neg')?.value?.trim() || '';

        const finalPrompt = useLock ? assembleFinalPrompts(rawScene, charInfo.name).finalPrompt : rawScene;

        runBtn.disabled = true;
        statusEl.textContent = '✨ 正在请求绘图接口…';
        resBox.innerHTML = `<div class="lumina-card-loading"><div class="lumina-shimmer-orb"></div><div class="lumina-loading-meta"><div class="lumina-loading-title">工坊凝绘中…</div><div class="lumina-loading-sub">${escapeHtml(finalPrompt)}</div></div></div>`;

        try {
            const t0 = performance.now();
            const out = await enqueueGenerationTask(() =>
                generateImage({ prompt: finalPrompt, negativePrompt: neg, size }),
            );
            const sec = ((performance.now() - t0) / 1000).toFixed(1);

            const saved = await saveIllustrationToVault({
                imageUrl: out.imageUrl,
                rawPrompt: rawScene,
                finalPrompt,
                negativePrompt: neg,
                characterName: useLock ? charInfo.name : '独立工坊',
                provider: out.provider,
                modelName: out.modelName,
                size: out.size,
            });

            statusEl.textContent = `✅ 生图完成（耗时 ${sec}s）`;
            resBox.innerHTML = `
                <div class="lumina-studio-figure">
                    <img src="${escapeHtml(saved.imageUrl)}" alt="Studio Result" />
                    <div class="lumina-studio-fig-bar">
                        <button type="button" class="lumina-btn" id="lumina-studio-zoom">🔍 放大预览</button>
                        <button type="button" class="lumina-btn lumina-btn-primary" id="lumina-studio-dl">💾 下载 PNG</button>
                    </div>
                </div>
            `;
            resBox.querySelector('#lumina-studio-zoom')?.addEventListener('click', () => {
                openImageLightbox(saved.imageUrl, finalPrompt);
            });
            resBox.querySelector('#lumina-studio-dl')?.addEventListener('click', () => {
                triggerDownloadImage(saved.imageUrl, 'lumina_studio');
            });
        } catch (err) {
            statusEl.textContent = `❌ 失败：${err?.message || err}`;
            resBox.innerHTML = `<div class="lumina-card-error"><div class="lumina-error-title">生图请求失败</div><div class="lumina-error-detail">${escapeHtml(err?.message || String(err))}</div></div>`;
        } finally {
            runBtn.disabled = false;
        }
    });
}

// --- Tab 2: Character Appearance Lock (角色与玩家双人外貌锁定) ---
function renderCharacterLockTab(container) {
    const cfg = getSettings();
    const charInfo = getActiveCharacterInfo();
    const currentLock = cfg.characterLocks?.[charInfo.name] || { appearanceTags: '', styleOverride: '' };

    const allLockedNames = Object.keys(cfg.characterLocks || {});

    container.innerHTML = `
        <div class="lumina-settings-layout">
            <div class="lumina-panel">
                <div class="lumina-section-head">
                    <div>
                        <h3>角色外貌锁定</h3>
                        <p class="lumina-muted">可锁定当前角色或任意群聊 NPC 的发色、瞳色与服装，多轮生图保持一致人设。</p>
                    </div>
                    <button type="button" id="lumina-btn-extract-desc" class="lumina-btn">🪄 从当前卡提取</button>
                </div>
                <div class="lumina-field">
                    <label>角色名称（默认自动填入当前角色，也可手输任意 NPC 名）</label>
                    <input type="text" id="lumina-lock-name" class="lumina-input" value="${escapeHtml(charInfo.name)}" />
                </div>
                <div class="lumina-field">
                    <label>固定外貌特征 Tag（英文逗号分隔）</label>
                    <textarea id="lumina-lock-tags" class="lumina-input" rows="3" placeholder="例如：1girl, long silver hair, violet eyes, hair ribbon, black gothic dress">${escapeHtml(currentLock.appearanceTags || '')}</textarea>
                </div>
                <div class="lumina-field">
                    <label>该角色专属画风覆盖（留空则继承全局画风）</label>
                    <input type="text" id="lumina-lock-style" class="lumina-input" placeholder="可选：例如 watercolor, cel shading..." value="${escapeHtml(currentLock.styleOverride || '')}" />
                </div>
                <div class="lumina-action-bar">
                    <button type="button" id="lumina-btn-save-lock" class="lumina-btn lumina-btn-primary">💾 保存角色外貌锁</button>
                </div>
            </div>

            <div class="lumina-panel">
                <h3>🧑‍🎨 玩家 ({{user}}) 自身外貌锁</h3>
                <p class="lumina-muted">当画面中出现双人互动（如 1boy、couple、holding hands 等）时，自动拼入你的角色外观。</p>
                <div class="lumina-field">
                    <label>玩家人设外貌 Tag</label>
                    <textarea id="lumina-player-tags" class="lumina-input" rows="2" placeholder="例如：1boy, short black hair, tall, dark trench coat">${escapeHtml(cfg.playerAppearanceTags || '')}</textarea>
                </div>
                <label class="lumina-check-row">
                    <input type="checkbox" id="lumina-player-auto" ${cfg.autoIncludePlayerOnTwoPerson !== false ? 'checked' : ''} />
                    <span>检测到双人互动标签时自动带入玩家外貌</span>
                </label>
                <button type="button" id="lumina-btn-save-player" class="lumina-btn lumina-btn-primary">💾 保存玩家外貌</button>

                <hr class="lumina-divider" />
                <h4>已锁定的角色库（${allLockedNames.length}）</h4>
                <div class="lumina-lock-list">
                    ${
                        allLockedNames.length === 0
                            ? '<div class="lumina-muted">暂无已保存的角色外貌锁</div>'
                            : allLockedNames
                                  .map(
                                      (nm) => `
                            <div class="lumina-lock-chip">
                                <div>
                                    <b>${escapeHtml(nm)}</b>
                                    <div class="lumina-muted">${escapeHtml(cfg.characterLocks[nm]?.appearanceTags || '')}</div>
                                </div>
                                <button type="button" class="lumina-btn lumina-del-lock" data-char="${escapeHtml(nm)}">删除</button>
                            </div>`,
                                  )
                                  .join('')
                    }
                </div>
            </div>
        </div>
    `;

    container.querySelector('#lumina-btn-extract-desc')?.addEventListener('click', () => {
        const suggested = suggestAppearanceFromDescription(charInfo.description);
        const input = container.querySelector('#lumina-lock-tags');
        if (input) input.value = suggested;
    });

    container.querySelector('#lumina-btn-save-lock')?.addEventListener('click', () => {
        const targetChar = container.querySelector('#lumina-lock-name')?.value?.trim() || charInfo.name;
        const tags = container.querySelector('#lumina-lock-tags')?.value?.trim() || '';
        const style = container.querySelector('#lumina-lock-style')?.value?.trim() || '';
        cfg.characterLocks = cfg.characterLocks || {};
        if (!tags && !style) {
            delete cfg.characterLocks[targetChar];
        } else {
            cfg.characterLocks[targetChar] = { appearanceTags: tags, styleOverride: style };
        }
        saveSettings();
        syncExtensionPromptInjection();
        renderCharacterLockTab(container);
    });

    container.querySelector('#lumina-btn-save-player')?.addEventListener('click', (e) => {
        cfg.playerAppearanceTags = container.querySelector('#lumina-player-tags')?.value?.trim() || '';
        cfg.autoIncludePlayerOnTwoPerson = Boolean(container.querySelector('#lumina-player-auto')?.checked);
        saveSettings();
        e.currentTarget.textContent = '✅ 已保存';
    });

    container.querySelectorAll('.lumina-del-lock').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetName = btn.getAttribute('data-char');
            if (targetName && cfg.characterLocks?.[targetName]) {
                delete cfg.characterLocks[targetName];
                saveSettings();
                syncExtensionPromptInjection();
                renderCharacterLockTab(container);
            }
        });
    });
}

// --- Tab 3: Gallery (浮光画廊 IndexedDB) ---
async function renderGalleryTab(container) {
    container.innerHTML = `<div class="lumina-muted">正在读取本地 IndexedDB 画廊…</div>`;
    const items = await listGalleryIllustrations(90);

    container.innerHTML = `
        <div class="lumina-gallery-top">
            <div>共珍藏 <b>${items.length}</b> 幅剧情与工坊画作（存储于浏览器本地 IndexedDB，刷新不丢失）</div>
            ${items.length > 0 ? '<button type="button" id="lumina-clear-gallery" class="lumina-btn">🗑️ 清空画廊缓存</button>' : ''}
        </div>
        ${
            items.length === 0
                ? `<div class="lumina-empty-hint"><div class="lumina-empty-icon">🖼️</div><div>画廊空空如也，去「独立工坊」试画一张或在聊天中触发剧情配图吧</div></div>`
                : `<div class="lumina-gallery-grid">
                    ${items
                        .map(
                            (it) => `
                        <div class="lumina-gallery-item" data-id="${escapeHtml(it.id)}">
                            <img src="${escapeHtml(it.imageUrl)}" alt="${escapeHtml(it.rawPrompt)}" loading="lazy" />
                            <div class="lumina-gallery-meta">
                                <div class="lumina-gallery-char">${escapeHtml(it.characterName)} · ${new Date(it.createdAt).toLocaleTimeString()}</div>
                                <div class="lumina-gallery-prompt" title="${escapeHtml(it.finalPrompt)}">${escapeHtml(it.rawPrompt)}</div>
                                <div class="lumina-gallery-acts">
                                    <button type="button" class="lumina-tool-btn" data-gact="copy">复制词</button>
                                    <button type="button" class="lumina-tool-btn" data-gact="dl">下载</button>
                                    <button type="button" class="lumina-tool-btn" data-gact="del">删除</button>
                                </div>
                            </div>
                        </div>`,
                        )
                        .join('')}
                   </div>`
        }
    `;

    const byId = new Map(items.map((x) => [x.id, x]));

    container.querySelector('#lumina-clear-gallery')?.addEventListener('click', async () => {
        if (!confirm('确定要清空本地画廊与消息图片缓存吗？')) return;
        await clearGalleryVault();
        renderGalleryTab(container);
    });

    container.querySelector('.lumina-gallery-grid')?.addEventListener('click', async (e) => {
        const card = e.target.closest('.lumina-gallery-item');
        if (!card) return;
        const item = byId.get(card.getAttribute('data-id'));
        if (!item) return;

        const btn = e.target.closest('[data-gact]');
        if (!btn) {
            if (e.target.tagName === 'IMG') openImageLightbox(item.imageUrl, item.finalPrompt);
            return;
        }
        const act = btn.getAttribute('data-gact');
        if (act === 'copy') {
            navigator.clipboard?.writeText(item.finalPrompt || item.rawPrompt);
            btn.textContent = '已复制';
        } else if (act === 'dl') {
            triggerDownloadImage(item.imageUrl, `lumina_${item.characterName}`);
        } else if (act === 'del') {
            await deleteGalleryIllustration(item.id);
            renderGalleryTab(container);
        }
    });
}

// --- Tab 4: API & Themes (接口与主题设置) ---
function renderSettingsTab(container) {
    const cfg = getSettings();

    container.innerHTML = `
        <div class="lumina-settings-layout">
            <div class="lumina-panel">
                <h3>🔌 绘图 API 接口配置</h3>
                <div class="lumina-field">
                    <label>接口协议类型</label>
                    <select id="lumina-cfg-provider" class="lumina-input">
                        ${Object.entries(PROVIDER_PRESETS)
                            .map(
                                ([k, v]) =>
                                    `<option value="${k}" ${cfg.provider === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`,
                            )
                            .join('')}
                    </select>
                </div>
                <div class="lumina-field">
                    <label>API Base URL（接口地址，自动兼容带或不带 /v1）</label>
                    <input type="text" id="lumina-cfg-url" class="lumina-input" value="${escapeHtml(cfg.apiBaseUrl)}" placeholder="https://api.xxx.com/v1" />
                </div>
                <div class="lumina-row-2">
                    <div class="lumina-field">
                        <label>API Key（仅保存在你本地浏览器）</label>
                        <input type="password" id="lumina-cfg-key" class="lumina-input" value="${escapeHtml(cfg.apiKey)}" placeholder="${escapeHtml(PROVIDER_PRESETS[cfg.provider]?.placeholderKey || 'sk-...')}" />
                    </div>
                    <div class="lumina-field">
                        <label>绘图模型名称（Model Name）</label>
                        <input type="text" id="lumina-cfg-model" class="lumina-input" value="${escapeHtml(cfg.modelName)}" placeholder="black-forest-labs/FLUX.1-schnell" />
                    </div>
                </div>
                <div class="lumina-row-3">
                    <div class="lumina-field">
                        <label>默认聊天配图尺寸</label>
                        <select id="lumina-cfg-size" class="lumina-input">
                            <option value="832x1216" ${cfg.imageSize === '832x1216' ? 'selected' : ''}>832 × 1216 (竖版)</option>
                            <option value="1024x1024" ${cfg.imageSize === '1024x1024' ? 'selected' : ''}>1024 × 1024 (方形)</option>
                            <option value="1216x832" ${cfg.imageSize === '1216x832' ? 'selected' : ''}>1216 × 832 (横版)</option>
                        </select>
                    </div>
                    <div class="lumina-field">
                        <label>最大并发队列</label>
                        <input type="number" id="lumina-cfg-conc" class="lumina-input" min="1" max="4" value="${Number(cfg.concurrency) || 1}" />
                    </div>
                    <div class="lumina-field">
                        <label>采样步数 (SD/HF)</label>
                        <input type="number" id="lumina-cfg-steps" class="lumina-input" min="4" max="60" value="${Number(cfg.steps) || 24}" />
                    </div>
                </div>
                <div class="lumina-action-bar">
                    <button type="button" id="lumina-cfg-save" class="lumina-btn lumina-btn-primary">💾 保存配置</button>
                    <button type="button" id="lumina-cfg-test" class="lumina-btn">⚡ 测试接口连通性</button>
                    <span id="lumina-cfg-status" class="lumina-status-text"></span>
                </div>

                <hr class="lumina-divider" />
                <h3>📦 预设配置包导入 / 导出</h3>
                <label class="lumina-check-row">
                    <input type="checkbox" id="lumina-export-with-key" />
                    <span>导出时包含 API Key（自己备份或分发专属配置时勾选，公开分享请勿勾选）</span>
                </label>
                <div class="lumina-action-bar">
                    <button type="button" id="lumina-btn-export-json" class="lumina-btn">📤 导出预设 (.json)</button>
                    <button type="button" id="lumina-btn-import-json" class="lumina-btn">📥 导入预设 (.json)</button>
                    <input type="file" id="lumina-file-import" accept=".json,application/json" hidden />
                </div>
            </div>

            <div class="lumina-panel">
                <h3>🎨 视觉主题与精选画风包</h3>
                <div class="lumina-theme-cards">
                    ${THEMES.map(
                        (t) => `
                        <button type="button" class="lumina-theme-card ${cfg.theme === t.id ? 'active' : ''}" data-theme="${t.id}">
                            <div class="lumina-theme-title">${escapeHtml(t.name)}</div>
                            <div class="lumina-muted">${escapeHtml(t.desc)}</div>
                        </button>`,
                    ).join('')}
                </div>

                <div class="lumina-field" style="margin-top:12px;">
                    <label>一键套用精选画风包</label>
                    <div class="lumina-preset-pills">
                        ${STYLE_PRESETS.map(
                            (p) => `<button type="button" class="lumina-tool-btn lumina-style-pill" data-preset="${p.id}">${escapeHtml(p.name)}</button>`,
                        ).join('')}
                    </div>
                </div>

                <div class="lumina-field" style="margin-top:12px;">
                    <label>全局正面画风前缀（自动拼在每条画面词最前面）</label>
                    <textarea id="lumina-cfg-pos" class="lumina-input" rows="2">${escapeHtml(cfg.globalPositivePrefix)}</textarea>
                </div>
                <div class="lumina-field">
                    <label>全局负面词（Negative Prompt）</label>
                    <input type="text" id="lumina-cfg-neg" class="lumina-input" value="${escapeHtml(cfg.globalNegativePrompt)}" />
                </div>

                <label class="lumina-check-row">
                    <input type="checkbox" id="lumina-cfg-inject" ${cfg.injectSystemPrompt ? 'checked' : ''} />
                    <span>自动向酒馆主聊天模型注入配图输出指令（免改角色卡自动出 <code>[img: ...]</code> 标签）</span>
                </label>
                <div class="lumina-field">
                    <label>注入系统规则模板 <button type="button" id="lumina-reset-rule" class="lumina-link-btn">恢复默认</button></label>
                    <textarea id="lumina-cfg-rule" class="lumina-input" rows="4">${escapeHtml(cfg.injectTemplate)}</textarea>
                </div>
            </div>
        </div>
    `;

    const collectForm = () => {
        cfg.provider = container.querySelector('#lumina-cfg-provider')?.value || 'openai_images';
        cfg.apiBaseUrl = container.querySelector('#lumina-cfg-url')?.value?.trim() || '';
        cfg.apiKey = container.querySelector('#lumina-cfg-key')?.value?.trim() || '';
        cfg.modelName = container.querySelector('#lumina-cfg-model')?.value?.trim() || '';
        cfg.imageSize = container.querySelector('#lumina-cfg-size')?.value || '832x1216';
        cfg.concurrency = Math.max(1, Math.min(4, parseInt(container.querySelector('#lumina-cfg-conc')?.value, 10) || 1));
        cfg.steps = Math.max(4, Math.min(60, parseInt(container.querySelector('#lumina-cfg-steps')?.value, 10) || 24));
        cfg.globalPositivePrefix = container.querySelector('#lumina-cfg-pos')?.value?.trim() || '';
        cfg.globalNegativePrompt = container.querySelector('#lumina-cfg-neg')?.value?.trim() || '';
        cfg.injectSystemPrompt = Boolean(container.querySelector('#lumina-cfg-inject')?.checked);
        cfg.injectTemplate = container.querySelector('#lumina-cfg-rule')?.value || DEFAULT_INJECT_RULE;
        saveSettings();
        syncExtensionPromptInjection();
    };

    container.querySelector('#lumina-cfg-provider')?.addEventListener('change', (e) => {
        const preset = PROVIDER_PRESETS[e.target.value];
        if (preset) {
            const urlInput = container.querySelector('#lumina-cfg-url');
            const modelInput = container.querySelector('#lumina-cfg-model');
            const keyInput = container.querySelector('#lumina-cfg-key');
            if (urlInput) urlInput.value = preset.defaultBaseUrl;
            if (modelInput) modelInput.value = preset.defaultModel;
            if (keyInput) keyInput.placeholder = preset.placeholderKey;
        }
    });

    container.querySelectorAll('.lumina-theme-card').forEach((card) => {
        card.addEventListener('click', () => {
            cfg.theme = card.getAttribute('data-theme') || 'obsidian';
            saveSettings();
            applyThemeAttribute();
            container.querySelectorAll('.lumina-theme-card').forEach((c) => c.classList.toggle('active', c === card));
        });
    });

    container.querySelector('#lumina-reset-rule')?.addEventListener('click', () => {
        const ruleEl = container.querySelector('#lumina-cfg-rule');
        if (ruleEl) ruleEl.value = DEFAULT_INJECT_RULE;
    });

    container.querySelectorAll('.lumina-style-pill').forEach((pill) => {
        pill.addEventListener('click', () => {
            const found = STYLE_PRESETS.find((x) => x.id === pill.getAttribute('data-preset'));
            if (!found) return;
            const posEl = container.querySelector('#lumina-cfg-pos');
            const negEl = container.querySelector('#lumina-cfg-neg');
            if (posEl) posEl.value = found.positive;
            if (negEl) negEl.value = found.negative;
            collectForm();
            if (statusEl) statusEl.textContent = `✨ 已切换为「${found.name}」画风`;
        });
    });

    container.querySelector('#lumina-btn-export-json')?.addEventListener('click', () => {
        collectForm();
        const includeKey = Boolean(container.querySelector('#lumina-export-with-key')?.checked);
        const exported = structuredClone(cfg);
        if (!includeKey) exported.apiKey = '';
        const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lumina-canvas-preset-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    });

    const fileInput = container.querySelector('#lumina-file-import');
    container.querySelector('#lumina-btn-import-json')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            if (typeof parsed !== 'object' || !parsed) throw new Error('无效的 JSON 格式');
            for (const [k, v] of Object.entries(parsed)) {
                if (k === 'apiKey' && !v) continue; // preserve existing key if preset omitted key
                cfg[k] = v;
            }
            saveSettings();
            applyThemeAttribute();
            syncExtensionPromptInjection();
            renderSettingsTab(container);
        } catch (err) {
            if (statusEl) statusEl.textContent = `❌ 导入失败：${err?.message || err}`;
        }
    });

    const statusEl = container.querySelector('#lumina-cfg-status');

    container.querySelector('#lumina-cfg-save')?.addEventListener('click', () => {
        collectForm();
        statusEl.textContent = '✅ 配置已保存并生效';
    });

    container.querySelector('#lumina-cfg-test')?.addEventListener('click', async (e) => {
        collectForm();
        const btn = e.currentTarget;
        btn.disabled = true;
        statusEl.textContent = '⚡ 正在发送 512×512 测试生图请求…';
        try {
            const res = await testApiConnection();
            statusEl.textContent = `✅ 连通成功！耗时 ${res.elapsedSec}s（点此预览）`;
            statusEl.style.cursor = 'pointer';
            statusEl.onclick = () => openImageLightbox(res.imageUrl, 'API 连通性测试样图');
        } catch (err) {
            statusEl.textContent = `❌ 连接失败：${err?.message || err}`;
            statusEl.onclick = null;
        } finally {
            btn.disabled = false;
        }
    });
}
