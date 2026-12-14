/**
 * 浮光绘卷 · Lumina Canvas — Main SillyTavern Extension Entrypoint
 * Install directly in SillyTavern via: Extensions -> Install Extension -> <GitHub Repo URL>
 */

import { syncExtensionPromptInjection } from './src/prompt.js';
import { processMessageElement, scanAllVisibleChatMessages } from './src/renderer.js';
import { getSTContext, getSettings } from './src/store.js';
import {
    applyThemeAttribute,
    mountFloatingOrb,
    mountSillyTavernSettingsDrawer,
    openWorkshopModal,
} from './src/workshop.js';

function bindSillyTavernEvents() {
    const ctx = getSTContext();
    if (ctx && ctx.eventSource && ctx.event_types) {
        const { eventSource, event_types } = ctx;

        const onMessageRendered = (mesId) => {
            if (!getSettings().enabled) return;
            const selector = `#chat .mes[mesid="${mesId}"], #chat .mes[data-message-id="${mesId}"]`;
            const mesEl = document.querySelector(selector);
            if (mesEl) {
                processMessageElement(mesEl);
            } else {
                setTimeout(scanAllVisibleChatMessages, 120);
            }
        };

        if (event_types.CHARACTER_MESSAGE_RENDERED) {
            eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, onMessageRendered);
        }
        if (event_types.USER_MESSAGE_RENDERED) {
            eventSource.on(event_types.USER_MESSAGE_RENDERED, onMessageRendered);
        }
        if (event_types.MESSAGE_UPDATED) {
            eventSource.on(event_types.MESSAGE_UPDATED, onMessageRendered);
        }
        if (event_types.MESSAGE_SWIPED) {
            eventSource.on(event_types.MESSAGE_SWIPED, () => setTimeout(scanAllVisibleChatMessages, 150));
        }
        if (event_types.CHAT_CHANGED) {
            eventSource.on(event_types.CHAT_CHANGED, () => {
                syncExtensionPromptInjection();
                setTimeout(scanAllVisibleChatMessages, 250);
            });
        }
    }

    // Resilient MutationObserver fallback for custom message templates or standalone preview
    const chatRoot = document.getElementById('chat') || document.querySelector('.lumina-preview-chat');
    if (chatRoot) {
        let timer = null;
        const observer = new MutationObserver(() => {
            if (!getSettings().enabled) return;
            clearTimeout(timer);
            timer = setTimeout(scanAllVisibleChatMessages, 220);
        });
        observer.observe(chatRoot, { childList: true, subtree: true });
    }
}

export function initLuminaCanvas() {
    applyThemeAttribute();
    mountFloatingOrb();
    mountSillyTavernSettingsDrawer();
    syncExtensionPromptInjection();
    bindSillyTavernEvents();
    setTimeout(scanAllVisibleChatMessages, 350);
    console.info('[浮光绘卷 · Lumina Canvas] Extension initialized.');
}

// Expose global helper for quick console or custom slash/button triggers
window.LuminaCanvas = {
    openWorkshop: openWorkshopModal,
    rescanChat: scanAllVisibleChatMessages,
};

if (typeof window.jQuery === 'function') {
    window.jQuery(() => initLuminaCanvas());
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initLuminaCanvas());
} else {
    initLuminaCanvas();
}
