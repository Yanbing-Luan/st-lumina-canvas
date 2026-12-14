/**
 * Lumina Canvas (浮光绘卷) — Multi-Backend Image Generation Client
 * Supports:
 * 1. openai_images : OpenAI compatible `/v1/images/generations` (FLUX / MJ Proxy / SiliconFlow / DALL-E / Gemini)
 * 2. openai_chat   : OpenAI compatible `/v1/chat/completions` image models (returns Markdown image URL or base64)
 * 3. huggingface   : HuggingFace Inference Router (`https://router.huggingface.co/hf-inference/models/<model>`)
 * 4. sd_webui      : Local Stable Diffusion WebUI / Forge (`/sdapi/v1/txt2img`)
 */

import { getSettings } from './store.js';

export const PROVIDER_PRESETS = {
    openai_images: {
        label: 'OpenAI 标准生图 (/v1/images/generations · 通用中转站/硅基流动)',
        defaultBaseUrl: 'https://api.siliconflow.cn/v1',
        defaultModel: 'Kwai-Kolors/Kolors',
        placeholderKey: 'sk-...',
    },
    openai_chat: {
        label: 'OpenAI 对话式生图 (/v1/chat/completions · MJ/GPT-4o-image/Gemini中转)',
        defaultBaseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-image',
        placeholderKey: 'sk-...',
    },
    huggingface: {
        label: 'HuggingFace Inference API (FLUX.1-schnell / SDXL)',
        defaultBaseUrl: 'https://router.huggingface.co/hf-inference/models',
        defaultModel: 'black-forest-labs/FLUX.1-schnell',
        placeholderKey: 'hf_...',
    },
    sd_webui: {
        label: '本地 Stable Diffusion WebUI / Forge (127.0.0.1:7860)',
        defaultBaseUrl: 'http://127.0.0.1:7860',
        defaultModel: 'local-sd-checkpoint',
        placeholderKey: '本地无需填写（如有鉴权可填）',
    },
};

function parseDimensions(sizeStr) {
    const m = String(sizeStr || '1024x1024').match(/^(\d+)\s*[xX×]\s*(\d+)$/);
    if (!m) return { width: 1024, height: 1024 };
    return {
        width: Math.max(256, Math.min(2048, parseInt(m[1], 10))),
        height: Math.max(256, Math.min(2048, parseInt(m[2], 10))),
    };
}

function normalizeEndpoint(baseUrl, targetSuffix) {
    let base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('请先在「接口与主题」中填写 API Base URL');
    if (base.endsWith(targetSuffix)) return base;
    if (targetSuffix.startsWith('/v1/') && base.endsWith('/v1')) {
        return base + targetSuffix.slice(3);
    }
    return base + targetSuffix;
}

async function blobToDataUrl(blob) {
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

async function tryPersistUrlAsDataUrl(url) {
    if (!url || url.startsWith('data:')) return url;
    try {
        const resp = await fetch(url);
        if (!resp.ok) return url;
        const blob = await resp.blob();
        if (blob.size > 0 && blob.size < 12 * 1024 * 1024) {
            return await blobToDataUrl(blob);
        }
    } catch {
        // If CORS blocks direct blob fetch on external CDN, keep raw URL so <img> tag still renders it natively
    }
    return url;
}

function extractImageFromMarkdownOrText(text) {
    if (!text) return null;
    const dataMatch = text.match(/(data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)/);
    if (dataMatch) return dataMatch[1];
    const mdMatch = text.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i);
    if (mdMatch) return mdMatch[1];
    const urlMatch = text.match(/(https?:\/\/[^\s"'<>]+\.(?:png|jpg|jpeg|webp|gif)(?:\?[^\s"'<>]*)?)/i);
    if (urlMatch) return urlMatch[1];
    const genericUrl = text.match(/(https?:\/\/[^\s"'<>)]+)/i);
    return genericUrl ? genericUrl[1] : null;
}

/**
 * Generate an image across any of the 4 supported backends.
 * @param {object} params
 * @param {string} params.prompt
 * @param {string} [params.negativePrompt]
 * @param {string} [params.size]
 * @returns {Promise<{imageUrl: string, provider: string, modelName: string, size: string}>}
 */
export async function generateImage({ prompt, negativePrompt = '', size = '' }) {
    const cfg = getSettings();
    const provider = cfg.provider || 'openai_images';
    const finalSize = size || cfg.imageSize || '832x1216';
    const { width, height } = parseDimensions(finalSize);
    const timeoutMs = Math.max(15, Number(cfg.timeoutSec) || 120) * 1000;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        if (provider === 'openai_images') {
            const endpoint = normalizeEndpoint(cfg.apiBaseUrl, '/v1/images/generations');
            const headers = { 'Content-Type': 'application/json' };
            if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;

            const body = {
                model: cfg.modelName || 'dall-e-3',
                prompt,
                n: 1,
                size: `${width}x${height}`,
            };
            if (negativePrompt) {
                body.negative_prompt = negativePrompt;
            }

            const resp = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            if (!resp.ok) {
                const errText = await resp.text().catch(() => '');
                throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 240) || resp.statusText}`);
            }

            const data = await resp.json();
            const first = data?.data?.[0] || data?.images?.[0];
            let imgUrl = '';
            if (first?.b64_json) {
                imgUrl = `data:image/png;base64,${first.b64_json}`;
            } else if (first?.url) {
                imgUrl = await tryPersistUrlAsDataUrl(first.url);
            } else if (typeof first === 'string') {
                imgUrl = first.startsWith('http') || first.startsWith('data:')
                    ? first
                    : `data:image/png;base64,${first}`;
            }
            if (!imgUrl) {
                throw new Error('接口返回成功但未解析到图片字段 (data[0].url / b64_json)');
            }
            return { imageUrl: imgUrl, provider, modelName: cfg.modelName, size: `${width}x${height}` };
        }

        if (provider === 'openai_chat') {
            const endpoint = normalizeEndpoint(cfg.apiBaseUrl, '/v1/chat/completions');
            const headers = { 'Content-Type': 'application/json' };
            if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;

            const fullPrompt = negativePrompt
                ? `Generate an illustration with size ${width}x${height}.\nPrompt: ${prompt}\nNegative prompt: ${negativePrompt}`
                : prompt;

            const resp = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model: cfg.modelName || 'gpt-4o-image',
                    messages: [{ role: 'user', content: fullPrompt }],
                    stream: false,
                }),
                signal: controller.signal,
            });

            if (!resp.ok) {
                const errText = await resp.text().catch(() => '');
                throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 240) || resp.statusText}`);
            }

            const data = await resp.json();
            const msg = data?.choices?.[0]?.message;
            let extracted = '';
            if (Array.isArray(msg?.content)) {
                for (const part of msg.content) {
                    if (part?.type === 'image_url' && part.image_url?.url) {
                        extracted = part.image_url.url;
                        break;
                    }
                    if (part?.text) {
                        const hit = extractImageFromMarkdownOrText(part.text);
                        if (hit) {
                            extracted = hit;
                            break;
                        }
                    }
                }
            } else {
                extracted = extractImageFromMarkdownOrText(String(msg?.content || ''));
            }

            if (!extracted) {
                throw new Error('对话生图接口返回内容中未检测到图片链接或 Base64 数据');
            }
            const persisted = await tryPersistUrlAsDataUrl(extracted);
            return { imageUrl: persisted, provider, modelName: cfg.modelName, size: `${width}x${height}` };
        }

        if (provider === 'huggingface') {
            let base = String(cfg.apiBaseUrl || 'https://router.huggingface.co/hf-inference/models').trim().replace(/\/+$/, '');
            const model = String(cfg.modelName || 'black-forest-labs/FLUX.1-schnell').trim();
            const endpoint = base.endsWith(model) ? base : `${base}/${model}`;
            const headers = { 'Content-Type': 'application/json' };
            if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;

            const resp = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    inputs: prompt,
                    parameters: {
                        negative_prompt: negativePrompt || undefined,
                        width,
                        height,
                        num_inference_steps: Number(cfg.steps) || 24,
                        guidance_scale: Number(cfg.cfgScale) || 3.5,
                    },
                }),
                signal: controller.signal,
            });

            if (!resp.ok) {
                const errText = await resp.text().catch(() => '');
                throw new Error(`HuggingFace HTTP ${resp.status}: ${errText.slice(0, 240)}`);
            }

            const blob = await resp.blob();
            const dataUrl = await blobToDataUrl(blob);
            return { imageUrl: dataUrl, provider, modelName: model, size: `${width}x${height}` };
        }

        if (provider === 'sd_webui') {
            const endpoint = normalizeEndpoint(cfg.apiBaseUrl || 'http://127.0.0.1:7860', '/sdapi/v1/txt2img');
            const headers = { 'Content-Type': 'application/json' };
            if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey.trim()}`;

            const resp = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    prompt,
                    negative_prompt: negativePrompt,
                    width,
                    height,
                    steps: Number(cfg.steps) || 24,
                    cfg_scale: Number(cfg.cfgScale) || 7.0,
                    sampler_name: 'DPM++ 2M Karras',
                }),
                signal: controller.signal,
            });

            if (!resp.ok) {
                const errText = await resp.text().catch(() => '');
                throw new Error(`SD WebUI HTTP ${resp.status}: ${errText.slice(0, 240)}`);
            }

            const data = await resp.json();
            const b64 = data?.images?.[0];
            if (!b64) throw new Error('SD WebUI 未返回 images[0] 数据');
            const imgUrl = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
            return { imageUrl: imgUrl, provider, modelName: cfg.modelName || 'SD-WebUI', size: `${width}x${height}` };
        }

        throw new Error(`未知的绘图接口类型: ${provider}`);
    } catch (err) {
        if (err?.name === 'AbortError') {
            throw new Error(`生图请求超时（超过 ${cfg.timeoutSec || 120} 秒）`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

export async function testApiConnection() {
    const t0 = performance.now();
    const res = await generateImage({
        prompt: '1girl, gentle smile, warm sunlight, cherry blossoms, anime portrait, masterpiece',
        size: '512x512',
    });
    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
    return { ...res, elapsedSec };
}
