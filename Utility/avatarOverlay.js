const path = require('path');
const axios = require('axios');
const sharp = require('sharp');

const OVERLAY_PATH = path.join(__dirname, '..', 'assets', 'overlays', 'noel.png');

// Taille de sortie : Discord recadre les avatars en 1024 max, 512 suffit largement et garde les GIF légers
const STATIC_SIZE = 1024;
const ANIMATED_SIZES = [512, 256];
// Limite d'envoi d'un bot sur un serveur sans boost (on garde de la marge)
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024;
const MAX_FRAMES = 300;

/** Télécharge l'image brute depuis le CDN Discord. */
async function download(url) {
    const { data } = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 10000,
        maxContentLength: MAX_DOWNLOAD_BYTES
    });
    return Buffer.from(data);
}

const overlayCache = new Map();
/** Overlay redimensionné, mis en cache (une seule fois par taille). */
async function getOverlay(size) {
    if (!overlayCache.has(size)) {
        overlayCache.set(size, sharp(OVERLAY_PATH).resize(size, size).png().toBuffer());
    }
    return overlayCache.get(size);
}

/** Avatar statique (ou 1re image d'un animé) + overlay -> PNG. */
async function applyStatic(input, size = STATIC_SIZE) {
    const overlay = await getOverlay(size);
    return sharp(input, { failOn: 'none' })
        .resize(size, size, { fit: 'cover' })
        .ensureAlpha()
        .composite([{ input: overlay }])
        .png({ compressionLevel: 9 })
        .toBuffer();
}

/** Avatar animé + overlay -> GIF animé (null si trop lourd même à la plus petite taille). */
async function applyAnimated(input) {
    const meta = await sharp(input, { animated: true, failOn: 'none' }).metadata();
    const pages = meta.pages ?? 1;
    if (pages < 2) return null;
    const frames = Math.min(pages, MAX_FRAMES);

    for (const size of ANIMATED_SIZES) {
        const overlay = await getOverlay(size);
        const frameBuffers = [];
        for (let i = 0; i < frames; i++) {
            // `page` : sharp décode chaque image déjà fusionnée avec les précédentes (gestion du « disposal » du GIF)
            const frame = await sharp(input, { page: i, failOn: 'none' })
                .resize(size, size, { fit: 'cover' })
                .ensureAlpha()
                .composite([{ input: overlay }])
                .raw()
                .toBuffer();
            frameBuffers.push(frame);
        }

        const out = await sharp(Buffer.concat(frameBuffers), {
            raw: { width: size, height: size * frames, channels: 4, pageHeight: size }
        })
            .gif({
                delay: (meta.delay ?? []).slice(0, frames),
                loop: meta.loop ?? 0,
                effort: 7,
                dither: 0.5
            })
            .toBuffer();

        if (out.length <= MAX_OUTPUT_BYTES) return { buffer: out, size, frames };
    }
    return null;
}

/**
 * Génère les fichiers pour un membre.
 * @returns {Promise<{original: {buffer: Buffer, ext: string}, animated: boolean, png: Buffer, gif: Buffer|null, gifTooBig: boolean}>}
 */
async function buildAvatars(avatarUrlStatic, avatarUrlAnimated) {
    const isAnimated = Boolean(avatarUrlAnimated);

    // Original conservé tel quel : gif pour un animé, png sinon
    const originalBuffer = await download(isAnimated ? avatarUrlAnimated : avatarUrlStatic);
    const original = { buffer: originalBuffer, ext: isAnimated ? 'gif' : 'png' };

    const png = await applyStatic(originalBuffer);
    let gif = null;
    let gifTooBig = false;
    if (isAnimated) {
        const result = await applyAnimated(originalBuffer).catch(() => null);
        if (result) gif = result.buffer;
        else gifTooBig = true;
    }

    return { original, animated: isAnimated, png, gif, gifTooBig };
}

module.exports = { buildAvatars, applyStatic, applyAnimated };
