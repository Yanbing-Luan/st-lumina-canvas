/**
 * Lumina Canvas (浮光绘卷) — Prompt Rule Injection, Character Appearance Lock & Tag Parser
 */

import {
    PROMPT_INJECT_KEY,
    getActiveCharacterInfo,
    getSTContext,
    getSettings,
} from './store.js';

// Matches [img: ...], [image: ...], <pic>...</pic>, <img_prompt>...</img_prompt>
const INLINE_TAG_REGEX = /(?:\[\s*(?:img|image|pic|绘卷)\s*[:：]\s*([^\]]+?)\s*\]|<(?:pic|img_prompt)>\s*([\s\S]*?)\s*<\/(?:pic|img_prompt)>)/gi;

/**
 * Sync or clear the extension system prompt inside SillyTavern's generation pipeline.
 */
export function syncExtensionPromptInjection() {
    const ctx = getSTContext();
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;

    const settings = getSettings();
    // extension_prompt_types.IN_CHAT = 1 in SillyTavern
    const IN_CHAT_POSITION = ctx.extension_prompt_types?.IN_CHAT ?? 1;

    if (!settings.enabled || !settings.injectSystemPrompt) {
        ctx.setExtensionPrompt(PROMPT_INJECT_KEY, '', IN_CHAT_POSITION, 0);
        return;
    }

    const charInfo = getActiveCharacterInfo();
    const lock = settings.characterLocks?.[charInfo.name];
    let ruleText = String(settings.injectTemplate || '').trim();

    if (lock?.appearanceTags?.trim()) {
        ruleText += `\nCharacter "${charInfo.name}" canonical appearance reference: ${lock.appearanceTags.trim()}`;
    }

    const depth = Math.max(0, Math.min(10, Number(settings.injectDepth) ?? 1));
    ctx.setExtensionPrompt(PROMPT_INJECT_KEY, ruleText, IN_CHAT_POSITION, depth);
}

/**
 * Assemble final positive & negative prompts combining global style, character appearance lock,
 * optional {{user}} player appearance lock on two-person scenes, and dynamic scene tags.
 */
export function assembleFinalPrompts(sceneTags, characterName = '', fullContextText = '') {
    const settings = getSettings();
    const activeChar = characterName || getActiveCharacterInfo().name;
    const charLock = settings.characterLocks?.[activeChar];

    const parts = [];
    if (charLock?.styleOverride?.trim()) {
        parts.push(charLock.styleOverride.trim());
    } else if (settings.globalPositivePrefix?.trim()) {
        parts.push(settings.globalPositivePrefix.trim());
    }

    if (charLock?.appearanceTags?.trim()) {
        parts.push(charLock.appearanceTags.trim());
    }

    // Match any additional locked NPCs explicitly mentioned in context or scene tags
    if (settings.characterLocks) {
        const searchPool = `${sceneTags || ''} ${fullContextText || ''}`.toLowerCase();
        for (const [npcName, lockObj] of Object.entries(settings.characterLocks)) {
            if (npcName === activeChar || !lockObj?.appearanceTags?.trim()) continue;
            if (npcName.length >= 2 && searchPool.includes(npcName.toLowerCase())) {
                parts.push(lockObj.appearanceTags.trim());
            }
        }
    }

    // Auto-include {{user}} player appearance tags on 2-person / interactive scenes
    if (settings.playerAppearanceTags?.trim() && settings.autoIncludePlayerOnTwoPerson) {
        const low = String(sceneTags || '').toLowerCase();
        if (/(1boy|2girls|2boys|couple|duo|together|hugging|holding hands|kissing|facing|looking at another)/i.test(low)) {
            parts.push(settings.playerAppearanceTags.trim());
        }
    }

    if (sceneTags?.trim()) {
        parts.push(sceneTags.trim());
    }

    const finalPrompt = parts
        .join(', ')
        .replace(/,\s*,+/g, ', ')
        .replace(/^\s*,\s*|\s*,\s*$/g, '');

    return {
        finalPrompt,
        negativePrompt: String(settings.globalNegativePrompt || '').trim(),
        characterName: activeChar,
    };
}

/**
 * Distill raw Chinese/English roleplay narrative text into concise English visual tags
 * using SillyTavern's built-in `generateQuietPrompt` (if available) or smart local fallback.
 */
export async function distillStoryToVisualTags(storyText, characterName = '') {
    const cleanStory = String(storyText || '')
        .replace(/\[(?:img|image|pic|绘卷)\s*[:：][^\]]*\]/gi, '')
        .trim()
        .slice(0, 1200);

    if (!cleanStory) {
        return 'atmospheric anime scene, soft cinematic lighting, detailed background';
    }

    const ctx = getSTContext();
    const settings = getSettings();

    if (ctx && typeof ctx.generateQuietPrompt === 'function') {
        try {
            const instruction = `${settings.directorPrompt || ''}\nCharacter: ${characterName || 'Protagonist'}\nPassage:\n${cleanStory}`;
            let generated = await ctx.generateQuietPrompt({ quietPrompt: instruction });
            if (typeof generated !== 'string' && generated?.text) {
                generated = generated.text;
            }
            const cleaned = String(generated || '')
                .replace(/^[\s"'`[\]()]+|[\s"'`[\]()]+$/g, '')
                .replace(/^(?:img|image|tags|prompt)\s*[:：]\s*/i, '')
                .replace(/\r?\n+/g, ', ')
                .trim();
            if (cleaned.length >= 6) {
                return cleaned;
            }
        } catch (err) {
            console.warn('[LuminaCanvas] generateQuietPrompt fallback:', err);
        }
    }

    // Fallback lightweight bilingual scene mood mapper when quiet generation is unavailable
    const moodTags = ['detailed anime scene', 'expressive character'];
    const keywordMap = [
        [/夜|晚|月|星/, 'night, moonlight, starry sky'],
        [/雨|伞|湿/, 'rain, wet streets, atmospheric reflections'],
        [/雪|冬|寒/, 'snowing, winter breath, soft cold light'],
        [/夕阳|黄昏|暮/, 'sunset, golden hour, warm amber rays'],
        [/晨|阳光|午后/, 'sunlight, dappled light, gentle breeze'],
        [/笑|弯起眼|微扬/, 'gentle smile, warm expression'],
        [/泪|哭|红了眼/, 'teary eyes, emotional expression'],
        [/脸红|羞/, 'blushing, shy gaze'],
        [/剑|刀|战|血/, 'dynamic action pose, dramatic rim lighting'],
        [/书|馆|桌|窗/, 'indoor window light, books, wooden desk, cozy atmosphere'],
        [/街|霓虹|城/, 'city street, glowing lights, depth of field'],
    ];
    for (const [re, eng] of keywordMap) {
        if (re.test(cleanStory)) moodTags.push(eng);
    }
    return moodTags.join(', ');
}

/**
 * Extract all illustration tags from a message string or HTML block.
 * @param {string} text
 * @returns {Array<{fullMatch: string, prompt: string, index: number}>}
 */
export function extractIllustrationTags(text) {
    if (!text) return [];
    const matches = [];
    INLINE_TAG_REGEX.lastIndex = 0;
    let m;
    let slotIdx = 0;
    while ((m = INLINE_TAG_REGEX.exec(text)) !== null) {
        const rawPrompt = (m[1] || m[2] || '').trim();
        if (rawPrompt.length >= 2) {
            matches.push({
                fullMatch: m[0],
                prompt: rawPrompt,
                slotIndex: slotIdx++,
            });
        }
    }
    return matches;
}

/**
 * Heuristic helper: extract visual keywords from a SillyTavern character description card.
 */
export function suggestAppearanceFromDescription(descText) {
    if (!descText) return '';
    // Match common English visual phrases or return a clean starter template
    const englishTokens = descText.match(/[a-zA-Z][a-zA-Z0-9\s-]{2,28}/g) || [];
    const visualHints = englishTokens
        .map((s) => s.trim())
        .filter((s) => /(hair|eyes|dress|uniform|tall|girl|boy|silver|black|blonde|blue|red|coat|glasses|ears|wings)/i.test(s))
        .slice(0, 8);
    if (visualHints.length > 0) {
        return visualHints.join(', ');
    }
    return '1girl, solo, detailed face, consistent outfit';
}
