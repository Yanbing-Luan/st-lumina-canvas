/**
 * Lumina Canvas (浮光绘卷) — Async Generation Queue & Non-Destructive Inline Bubble Renderer
 */

import { generateImage } from './api.js';
import { assembleFinalPrompts, distillStoryToVisualTags } from './prompt.js';
import {
    buildSlotKey,
    getActiveCharacterInfo,
    getActiveChatId,
    getCachedSlotIllustration,
    getSettings,
    saveIllustrationToVault,
} from './store.js';

// Matches [img: ...], [image: ...], <pic>...</pic>, or HTML-escaped &lt;pic&gt;...&lt;/pic&gt; inside .mes_text
const HTML_INLINE_TAG_RE = /(?:\[\s*(?:img|image|pic|绘卷)\s*[:：]\s*([^\]<>]+?)\s*\]|(?:<|&lt;)(?:pic|img_prompt)(?:>|&gt;)\s*([\s\S]*?)\s*(?:<|&lt;)\/(?:pic|img_prompt)(?:>|&gt;))/gi;

const _queue = [];
let _runningCount = 0;
const _queueListeners = new Set();

export function subscribeQueueStatus(fn) {
    _queueListeners.add(fn);
    fn(_runningCount + _queue.length);
    return () => _queueListeners.delete(fn);
}

function notifyQueueListeners() {
    const total = _runningCount + _queue.length;
    for (const fn of _queueListeners) {
        try {
            fn(total);
        } catch {
            // ignore listener error
        }
    }
}

export function enqueueGenerationTask(taskFn) {
    return new Promise((resolve, reject) => {
        _queue.push({ taskFn, resolve, reject });
        notifyQueueListeners();
        pumpQueue();
    });
}

function pumpQueue() {
    const maxConc = Math.max(1, Math.min(4, Number(getSettings().concurrency) || 1));
    while (_runningCount < maxConc && _queue.length > 0) {
        const job = _queue.shift();
        _runningCount++;
        notifyQueueListeners();
        Promise.resolve()
            .then(() => job.taskFn())
            .then((res) => job.resolve(res))
            .catch((err) => job.reject(err))
            .finally(() => {
                _runningCount--;
                notifyQueueListeners();
                pumpQueue();
            });
    }
}

export function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function openImageLightbox(imageUrl, caption = '') {
    let overlay = document.getElementById('lumina-lightbox-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'lumina-lightbox-overlay';
        overlay.className = 'lumina-lightbox-overlay';
        overlay.innerHTML = `
            <div class="lumina-lightbox-inner">
                <button class="lumina-lightbox-close" title="关闭预览">✕</button>
                <img class="lumina-lightbox-img" src="" alt="Lumina Preview" />
                <div class="lumina-lightbox-caption"></div>
            </div>
        `;
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('.lumina-lightbox-close')) {
                overlay.classList.remove('active');
            }
        });
        document.body.appendChild(overlay);
    }
    overlay.querySelector('.lumina-lightbox-img').src = imageUrl;
    overlay.querySelector('.lumina-lightbox-caption').textContent = caption;
    overlay.classList.add('active');
}

export function triggerDownloadImage(imageUrl, filenamePrefix = 'lumina_canvas') {
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = `${filenamePrefix}_${Date.now()}.png`;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    a.remove();
}

/**
 * Scan and transform all [img: ...] tags inside a single SillyTavern message DOM element.
 * @param {HTMLElement} mesEl - The `.mes` element
 */
export async function processMessageElement(mesEl) {
    const settings = getSettings();
    if (!settings.enabled || !mesEl) return;

    const textEl = mesEl.querySelector('.mes_text');
    if (!textEl) return;

    // Avoid touching messages while SillyTavern is actively streaming tokens
    if (mesEl.classList.contains('streaming') || textEl.querySelector('.cursor')) return;

    if (settings.showMessageActionBtn !== false) {
        mountMessageQuickButton(mesEl, textEl);
    }

    const rawHtml = textEl.innerHTML;
    if (!rawHtml || (!rawHtml.includes('[') && !rawHtml.includes('pic') && !rawHtml.includes('img_prompt'))) {
        return;
    }

    const mesId = mesEl.getAttribute('mesid') || mesEl.getAttribute('data-message-id') || '0';
    const chatId = getActiveChatId();
    const charName = mesEl.querySelector('.name_text')?.textContent?.trim() || getActiveCharacterInfo().name;

    let slotCounter = textEl.querySelectorAll('.lumina-inline-card').length;
    let modified = false;

    HTML_INLINE_TAG_RE.lastIndex = 0;
    const replacedHtml = rawHtml.replace(HTML_INLINE_TAG_RE, (_full, g1, g2) => {
        const scenePrompt = String(g1 || g2 || '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (scenePrompt.length < 2) return _full;

        modified = true;
        const slotIndex = slotCounter++;
        const slotKey = buildSlotKey(chatId, mesId, slotIndex, scenePrompt);
        return `<div class="lumina-inline-card" data-slot-key="${escapeHtml(slotKey)}" data-raw-prompt="${escapeHtml(scenePrompt)}" data-char-name="${escapeHtml(charName)}"></div>`;
    });

    if (modified) {
        textEl.innerHTML = replacedHtml;
    }

    const cards = textEl.querySelectorAll('.lumina-inline-card:not([data-lumina-mounted="1"])');
    for (const card of cards) {
        card.setAttribute('data-lumina-mounted', '1');
        mountInlineCard(card);
    }
}

function mountMessageQuickButton(mesEl, textEl) {
    if (mesEl.querySelector('.lumina-mes-quick-btn')) return;
    const bar =
        mesEl.querySelector('.extraMesButtons') ||
        mesEl.querySelector('.mes_buttons') ||
        mesEl.querySelector('.mes_head');
    if (!bar) return;

    const btn = document.createElement('div');
    btn.className = 'mes_button lumina-mes-quick-btn';
    btn.title = '浮光绘卷：根据本条剧情自动提炼画面并生成插图';
    btn.innerHTML = '✦ 绘卷';

    btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (btn.classList.contains('is-working')) return;
        btn.classList.add('is-working');
        const origText = btn.innerHTML;
        btn.innerHTML = '✦ 提词中…';

        try {
            const mesId = mesEl.getAttribute('mesid') || mesEl.getAttribute('data-message-id') || '0';
            const chatId = getActiveChatId();
            const charName = mesEl.querySelector('.name_text')?.textContent?.trim() || getActiveCharacterInfo().name;

            // Extract narrative text excluding existing Lumina cards
            const clone = textEl.cloneNode(true);
            clone.querySelectorAll('.lumina-inline-card').forEach((n) => n.remove());
            const storyText = clone.textContent || '';

            const distilledTags = await distillStoryToVisualTags(storyText, charName);
            const slotIndex = textEl.querySelectorAll('.lumina-inline-card').length + 100;
            const slotKey = buildSlotKey(chatId, mesId, slotIndex, distilledTags);

            const card = document.createElement('div');
            card.className = 'lumina-inline-card';
            card.setAttribute('data-slot-key', slotKey);
            card.setAttribute('data-raw-prompt', distilledTags);
            card.setAttribute('data-char-name', charName);
            card.setAttribute('data-lumina-mounted', '1');
            textEl.appendChild(card);

            runCardGeneration(card, distilledTags, charName, slotKey, null);
        } finally {
            btn.classList.remove('is-working');
            btn.innerHTML = origText;
        }
    });

    bar.prepend(btn);
}

export function scanAllVisibleChatMessages() {
    const settings = getSettings();
    if (!settings.enabled) return;
    const nodes = document.querySelectorAll('#chat .mes, .lumina-preview-chat .mes');
    nodes.forEach((el) => {
        processMessageElement(el);
    });
}

async function mountInlineCard(card) {
    const slotKey = card.getAttribute('data-slot-key') || '';
    const rawPrompt = card.getAttribute('data-raw-prompt') || '';
    const charName = card.getAttribute('data-char-name') || getActiveCharacterInfo().name;

    // 1. Check IndexedDB slot cache first so page refreshes never re-bill API calls!
    const cached = await getCachedSlotIllustration(slotKey);
    if (cached && cached.imageUrl) {
        renderCompletedCard(card, cached, rawPrompt, charName, slotKey);
        return;
    }

    // 2. Auto-generate or show manual trigger button
    if (getSettings().autoGenerateInChat) {
        runCardGeneration(card, rawPrompt, charName, slotKey, null);
    } else {
        renderManualTriggerCard(card, rawPrompt, charName, slotKey);
    }
}

function renderManualTriggerCard(card, rawPrompt, charName, slotKey) {
    card.innerHTML = `
        <div class="lumina-card-standby">
            <div class="lumina-standby-head">
                <span class="lumina-badge">✨ 浮光绘卷</span>
                <span class="lumina-standby-prompt" title="${escapeHtml(rawPrompt)}">${escapeHtml(rawPrompt)}</span>
            </div>
            <button type="button" class="lumina-btn lumina-btn-primary lumina-trigger-btn">🎨 绘出此幕</button>
        </div>
    `;
    card.querySelector('.lumina-trigger-btn')?.addEventListener('click', () => {
        runCardGeneration(card, rawPrompt, charName, slotKey, null);
    });
}

function renderLoadingSkeleton(card, rawPrompt) {
    card.innerHTML = `
        <div class="lumina-card-loading">
            <div class="lumina-shimmer-orb"></div>
            <div class="lumina-loading-meta">
                <div class="lumina-loading-title">浮光凝绘中…</div>
                <div class="lumina-loading-sub">${escapeHtml(rawPrompt)}</div>
            </div>
        </div>
    `;
}

/**
 * Run generation (supports non-destructive redraw: keeps `existingRecord` visible until new image arrives!).
 */
async function runCardGeneration(card, rawPrompt, charName, slotKey, existingRecord = null) {
    if (existingRecord) {
        card.classList.add('is-redrawing');
        const statusEl = card.querySelector('.lumina-redraw-banner');
        if (statusEl) statusEl.textContent = '✨ 正在重新凝绘新画面（原图保留至新图完成）…';
    } else {
        renderLoadingSkeleton(card, rawPrompt);
    }

    try {
        const { finalPrompt, negativePrompt, characterName } = assembleFinalPrompts(rawPrompt, charName);
        const result = await enqueueGenerationTask(() =>
            generateImage({
                prompt: finalPrompt,
                negativePrompt,
            }),
        );

        const saved = await saveIllustrationToVault(
            {
                imageUrl: result.imageUrl,
                rawPrompt,
                finalPrompt,
                negativePrompt,
                characterName,
                provider: result.provider,
                modelName: result.modelName,
                size: result.size,
            },
            slotKey,
        );

        card.classList.remove('is-redrawing');
        renderCompletedCard(card, saved, rawPrompt, charName, slotKey);
    } catch (err) {
        card.classList.remove('is-redrawing');
        const msg = err?.message || String(err);
        if (existingRecord) {
            // Non-destructive failure: keep existing image intact and show subtle toast banner
            const banner = card.querySelector('.lumina-redraw-banner');
            if (banner) {
                banner.textContent = `⚠️ 重绘未成功：${msg}`;
                banner.classList.add('is-error');
            }
            return;
        }

        card.innerHTML = `
            <div class="lumina-card-error">
                <div class="lumina-error-title">⚠️ 浮光绘卷生图未成功</div>
                <div class="lumina-error-detail">${escapeHtml(msg)}</div>
                <div class="lumina-error-prompt">Tag: ${escapeHtml(rawPrompt)}</div>
                <div class="lumina-error-actions">
                    <button type="button" class="lumina-btn lumina-btn-primary lumina-retry-btn">🔄 重试</button>
                    <button type="button" class="lumina-btn lumina-open-cfg-btn">⚙️ 检查接口设置</button>
                </div>
            </div>
        `;
        card.querySelector('.lumina-retry-btn')?.addEventListener('click', () => {
            runCardGeneration(card, rawPrompt, charName, slotKey, null);
        });
        card.querySelector('.lumina-open-cfg-btn')?.addEventListener('click', () => {
            window.dispatchEvent(new CustomEvent('lumina:open-workshop', { detail: { tab: 'settings' } }));
        });
    }
}

function renderCompletedCard(card, record, rawPrompt, charName, slotKey) {
    card.setAttribute('data-raw-prompt', rawPrompt);
    card.innerHTML = `
        <div class="lumina-card-figure">
            <div class="lumina-redraw-banner"></div>
            <img class="lumina-inline-img" src="${escapeHtml(record.imageUrl)}" alt="${escapeHtml(rawPrompt)}" loading="lazy" />
            <div class="lumina-img-toolbar">
                <button type="button" class="lumina-tool-btn" data-act="redraw" title="保留当前画作直到新画作生成完成">🔄 再绘一张</button>
                <button type="button" class="lumina-tool-btn" data-act="edit" title="微调本幕提示词并重绘">✏️ 微调</button>
                <button type="button" class="lumina-tool-btn" data-act="zoom" title="全屏放大查看">🔍 放大</button>
                <button type="button" class="lumina-tool-btn" data-act="save" title="保存原图到本地">💾 保存</button>
            </div>
            <div class="lumina-inline-editor" hidden>
                <textarea class="lumina-input lumina-edit-textarea" rows="2">${escapeHtml(rawPrompt)}</textarea>
                <div class="lumina-editor-row">
                    <button type="button" class="lumina-btn lumina-btn-primary" data-act="apply-edit">✨ 按新词重绘</button>
                    <button type="button" class="lumina-btn" data-act="cancel-edit">取消</button>
                </div>
            </div>
        </div>
    `;

    const figureEl = card.querySelector('.lumina-card-figure');
    const imgEl = card.querySelector('.lumina-inline-img');
    const editorEl = card.querySelector('.lumina-inline-editor');

    imgEl?.addEventListener('click', () => {
        openImageLightbox(record.imageUrl, rawPrompt);
    });

    figureEl?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.getAttribute('data-act');
        if (act === 'redraw') {
            runCardGeneration(card, rawPrompt, charName, slotKey, record);
        } else if (act === 'edit') {
            editorEl.hidden = !editorEl.hidden;
        } else if (act === 'cancel-edit') {
            editorEl.hidden = true;
        } else if (act === 'apply-edit') {
            const nextPrompt = card.querySelector('.lumina-edit-textarea')?.value?.trim() || rawPrompt;
            editorEl.hidden = true;
            runCardGeneration(card, nextPrompt, charName, slotKey, record);
        } else if (act === 'zoom') {
            openImageLightbox(record.imageUrl, rawPrompt);
        } else if (act === 'save') {
            triggerDownloadImage(record.imageUrl, `lumina_${charName}`);
        }
    });
}
