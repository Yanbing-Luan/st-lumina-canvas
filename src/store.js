/**
 * Lumina Canvas (浮光绘卷) — State Management & IndexedDB Persistent Image Vault
 * Pure ES Module, compatible with SillyTavern 1.12+ and standalone browser preview.
 */

export const MODULE_NAME = 'lumina_canvas';
export const PROMPT_INJECT_KEY = 'lumina_canvas_prompt_rule';

export const DEFAULT_INJECT_RULE = `[Illustration System Instruction]
When the story reaches a vivid visual moment, atmospheric scene change, or expressive character action, append ONE concise image generation tag at the end of that paragraph using the exact format:
[img: english comma-separated visual tags describing character expression, pose, clothing, background, lighting, camera angle]
Rules:
1. Inside [img: ...], use ONLY English Danbooru/FLUX descriptive tags (no Chinese, no dialogue, no meta commentary).
2. Output at most 1-2 [img: ...] tags per response so illustrations highlight key moments naturally.`;

export const STYLE_PRESETS = [
    {
        id: 'vn_cg',
        name: '✨ 剧场厚涂 CG',
        positive: 'masterpiece, best quality, ultra-detailed, anime visual novel cg, rich impasto lighting, atmospheric depth, expressive eyes, dramatic shadows',
        negative: 'lowres, bad anatomy, bad hands, missing fingers, extra digits, blurry, watermark, text, signature, flat color',
    },
    {
        id: 'cel_anime',
        name: '🌸 清透赛璐璐番剧',
        positive: 'masterpiece, best quality, key visual, clean cel shading, crisp lineart, vibrant colors, soft sunlight, anime screenshot aesthetic',
        negative: 'lowres, 3d, photorealistic, bad anatomy, bad hands, blurry, watermark, text, oil painting, heavy noise',
    },
    {
        id: 'guofeng',
        name: '🖌️ 东方水墨仙侠',
        positive: 'masterpiece, best quality, chinese ink wash and watercolor fantasy, ethereal mist, flowing silk robes, elegant traditional aesthetics, soft ambient glow',
        negative: 'lowres, modern buildings, western sci-fi, bad anatomy, bad hands, watermark, text, harsh neon',
    },
    {
        id: 'film_real',
        name: '📷 胶片电影写实',
        positive: 'RAW photo, 35mm cinema lens, shallow depth of field, natural skin texture, volumetric film lighting, subtle film grain, photorealistic, 8k uhd',
        negative: 'anime, cartoon, illustration, 3d render, plastic skin, bad anatomy, deformed hands, watermark, text',
    },
    {
        id: 'gothic',
        name: '🌙 暗黑哥特幻想',
        positive: 'masterpiece, best quality, dark gothic fantasy illustration, intricate lace and silver ornaments, candlelight chiaroscuro, painterly texture, mysterious mood',
        negative: 'lowres, bright pastel background, bad anatomy, bad hands, watermark, text, blurry',
    },
];

export const DEFAULT_DIRECTOR_PROMPT = `Read the following roleplay passage and convert its most vivid visual moment into ONE single line of comma-separated English image generation tags (subject count like 1girl/1boy, expression, pose, clothing, environment, lighting, camera angle). Output ONLY the English comma-separated tags with no prefix, no brackets, and no explanation.`;

export const DEFAULT_SETTINGS = {
    enabled: true,
    autoGenerateInChat: true,
    showMessageActionBtn: true,
    injectSystemPrompt: true,
    injectDepth: 1,
    injectTemplate: DEFAULT_INJECT_RULE,
    directorPrompt: DEFAULT_DIRECTOR_PROMPT,
    showFloatingOrb: true,
    orbPosition: { right: 22, bottom: 96 },
    theme: 'obsidian', // 'obsidian' | 'sakura' | 'celadon' | 'cyber'

    // Provider: 'openai_images' | 'openai_chat' | 'huggingface' | 'sd_webui'
    provider: 'openai_images',
    apiBaseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '',
    modelName: 'Kwai-Kolors/Kolors',
    imageSize: '832x1216',
    steps: 24,
    cfgScale: 7.0,
    concurrency: 1,
    timeoutSec: 120,

    globalPositivePrefix: STYLE_PRESETS[0].positive,
    globalNegativePrompt: STYLE_PRESETS[0].negative,
    playerAppearanceTags: '',
    autoIncludePlayerOnTwoPerson: true,
    characterLocks: {},
};

/**
 * Safely retrieve SillyTavern context, or return a standalone mock bridge when opened in preview.html.
 */
export function getSTContext() {
    if (typeof window !== 'undefined' && window.SillyTavern && typeof window.SillyTavern.getContext === 'function') {
        return window.SillyTavern.getContext();
    }
    return window.__LUMINA_MOCK_ST_CONTEXT__ || null;
}

export function getSettings() {
    const ctx = getSTContext();
    if (ctx && ctx.extensionSettings) {
        if (!ctx.extensionSettings[MODULE_NAME]) {
            ctx.extensionSettings[MODULE_NAME] = structuredClone(DEFAULT_SETTINGS);
        } else {
            // Merge any newly added default fields
            for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
                if (ctx.extensionSettings[MODULE_NAME][k] === undefined) {
                    ctx.extensionSettings[MODULE_NAME][k] = structuredClone(v);
                }
            }
        }
        return ctx.extensionSettings[MODULE_NAME];
    }

    // Standalone localStorage fallback for preview.html
    if (!window.__LUMINA_STANDALONE_SETTINGS__) {
        try {
            const raw = localStorage.getItem('lumina_canvas_standalone_settings');
            window.__LUMINA_STANDALONE_SETTINGS__ = raw
                ? { ...structuredClone(DEFAULT_SETTINGS), ...JSON.parse(raw) }
                : structuredClone(DEFAULT_SETTINGS);
        } catch {
            window.__LUMINA_STANDALONE_SETTINGS__ = structuredClone(DEFAULT_SETTINGS);
        }
    }
    return window.__LUMINA_STANDALONE_SETTINGS__;
}

export function saveSettings() {
    const ctx = getSTContext();
    if (ctx && typeof ctx.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
        return;
    }
    if (window.__LUMINA_STANDALONE_SETTINGS__) {
        try {
            localStorage.setItem(
                'lumina_canvas_standalone_settings',
                JSON.stringify(window.__LUMINA_STANDALONE_SETTINGS__),
            );
        } catch (err) {
            console.warn('[LuminaCanvas] Standalone settings save failed:', err);
        }
    }
}

export function getActiveCharacterInfo() {
    const ctx = getSTContext();
    if (ctx) {
        const charId = ctx.characterId;
        if (charId !== undefined && charId !== null && Array.isArray(ctx.characters) && ctx.characters[charId]) {
            const ch = ctx.characters[charId];
            return {
                name: ch.name || ctx.name2 || '当前角色',
                description: ch.description || ch.data?.description || '',
                avatar: ch.avatar || '',
            };
        }
        if (ctx.name2) {
            return { name: ctx.name2, description: '', avatar: '' };
        }
    }
    return { name: '默认角色', description: '', avatar: '' };
}

export function getActiveChatId() {
    const ctx = getSTContext();
    if (ctx && typeof ctx.getCurrentChatId === 'function') {
        return String(ctx.getCurrentChatId() || 'default_chat');
    }
    if (ctx && ctx.chatId) {
        return String(ctx.chatId);
    }
    return 'standalone_preview_chat';
}

// ============================================================================
// IndexedDB Persistent Image Vault (Gallery + Inline Message Slot Cache)
// ============================================================================

const DB_NAME = 'LuminaCanvasVaultDB';
const DB_VERSION = 1;
const STORE_IMAGES = 'illustrations';
const STORE_SLOTS = 'message_slots';

let _dbPromise = null;

function openVaultDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (ev) => {
            const db = ev.target.result;
            if (!db.objectStoreNames.contains(STORE_IMAGES)) {
                const imgStore = db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
                imgStore.createIndex('createdAt', 'createdAt', { unique: false });
                imgStore.createIndex('characterName', 'characterName', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_SLOTS)) {
                db.createObjectStore(STORE_SLOTS, { keyPath: 'slotKey' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return _dbPromise;
}

export function buildSlotKey(chatId, mesId, slotIndex, rawPrompt) {
    // Hash rawPrompt lightly so editing a message updates its slot while page reloads hit cache
    let h = 2166136261;
    const s = String(rawPrompt || '').trim();
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return `${chatId}::${mesId}::${slotIndex}::${(h >>> 0).toString(16)}`;
}

export async function saveIllustrationToVault(record, slotKey = null) {
    const db = await openVaultDB();
    const item = {
        id: record.id || `lum_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        imageUrl: record.imageUrl,
        rawPrompt: record.rawPrompt || '',
        finalPrompt: record.finalPrompt || '',
        negativePrompt: record.negativePrompt || '',
        characterName: record.characterName || '未命名',
        provider: record.provider || '',
        modelName: record.modelName || '',
        size: record.size || '',
        createdAt: record.createdAt || Date.now(),
    };

    await new Promise((resolve, reject) => {
        const storeNames = slotKey ? [STORE_IMAGES, STORE_SLOTS] : [STORE_IMAGES];
        const tx = db.transaction(storeNames, 'readwrite');
        tx.objectStore(STORE_IMAGES).put(item);
        if (slotKey) {
            tx.objectStore(STORE_SLOTS).put({
                slotKey,
                imageId: item.id,
                updatedAt: Date.now(),
            });
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
    return item;
}

export async function getCachedSlotIllustration(slotKey) {
    try {
        const db = await openVaultDB();
        const slot = await new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_SLOTS], 'readonly');
            const req = tx.objectStore(STORE_SLOTS).get(slotKey);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
        if (!slot || !slot.imageId) return null;

        return await new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_IMAGES], 'readonly');
            const req = tx.objectStore(STORE_IMAGES).get(slot.imageId);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null;
    }
}

export async function listGalleryIllustrations(limit = 80, characterFilter = '') {
    const db = await openVaultDB();
    return await new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_IMAGES], 'readonly');
        const idx = tx.objectStore(STORE_IMAGES).index('createdAt');
        const results = [];
        const req = idx.openCursor(null, 'prev');
        req.onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (!cursor || results.length >= limit) {
                resolve(results);
                return;
            }
            const val = cursor.value;
            if (!characterFilter || val.characterName === characterFilter) {
                results.push(val);
            }
            cursor.continue();
        };
        req.onerror = () => reject(req.error);
    });
}

export async function deleteGalleryIllustration(id) {
    const db = await openVaultDB();
    await new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_IMAGES], 'readwrite');
        tx.objectStore(STORE_IMAGES).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

export async function clearGalleryVault() {
    const db = await openVaultDB();
    await new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_IMAGES, STORE_SLOTS], 'readwrite');
        tx.objectStore(STORE_IMAGES).clear();
        tx.objectStore(STORE_SLOTS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}
