// The phone's camera (Photos on phone.html): the picture side of it.
// DigiCamera.viewfinder() draws the live picture as a small, coarse colour
// screen, and DigiCamera.shoot() makes a photo look like it came off a
// pocket digital camera from around 2005: not many real pixels, too much
// sharpening, blown highlights, punchy colours and speckled shadows.
// The camera screen itself (keys, starting the camera) is in phone.js.
const DigiCamera = (function() {
    'use strict';

    const W = 1280, H = 960;        // size of the saved photo
    const SENSOR = 0.62;            // how much real detail it has (1 = all of it)
    const SHARPEN = 0.9;
    const SATURATION = 1.22;
    const EXPOSURE = 1.1;           // over 1 clips the highlights
    const NOISE = 15;
    const JPEG_QUALITY = 0.72;      // low enough to show some blockiness

    const makeCanvas = (w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c;
    };

    // Draw the middle of a video or image so it fills w x h
    function drawCover(ctx, source, w, h, mirror) {
        const sw = source.videoWidth || source.naturalWidth;
        const sh = source.videoHeight || source.naturalHeight;
        const scale = Math.min(sw / w, sh / h);
        const cw = w * scale, ch = h * scale;
        ctx.save();
        if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
        ctx.restore();
    }

    // The canvas is small; phone.css blows it up with square pixels
    function viewfinder(canvas, source, mirror) {
        drawCover(canvas.getContext('2d'), source, canvas.width, canvas.height, mirror);
    }

    // Gives a promise of the finished JPEG
    function shoot(source) {
        const sensor = makeCanvas(Math.round(W * SENSOR), Math.round(H * SENSOR));
        const sctx = sensor.getContext('2d');
        sctx.imageSmoothingQuality = 'high';
        drawCover(sctx, source, sensor.width, sensor.height, false);

        const photo = makeCanvas(W, H);
        const ctx = photo.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(sensor, 0, 0, W, H);
        process(ctx);
        return new Promise(done => photo.toBlob(done, 'image/jpeg', JPEG_QUALITY));
    }

    function process(ctx) {
        const image = ctx.getImageData(0, 0, W, H);
        const d = image.data;
        const src = new Uint8ClampedArray(d);

        // Tone curve: exposure, then a bit of an S so shadows go dark
        const curve = new Float32Array(256);
        for (let i = 0; i < 256; i++) {
            const x = Math.min(1, i / 255 * EXPOSURE);
            curve[i] = 255 * (x + (x * x * (3 - 2 * x) - x) * 0.45);
        }
        // Colour noise comes in blotches a few pixels wide
        const BLOTCH = 4, cols = W / BLOTCH;
        const blotches = new Float32Array(cols * (H / BLOTCH) * 2);
        for (let i = 0; i < blotches.length; i++) blotches[i] = Math.random() - 0.5;

        const R = 2;                // sharpening radius: wide, so edges get halos
        const rgb = [0, 0, 0];
        for (let y = 0, i = 0; y < H; y++) {
            const up = (y >= R ? -R : 0) * W * 4, down = (y < H - R ? R : 0) * W * 4;
            const row = Math.floor(y / BLOTCH) * cols;
            for (let x = 0; x < W; x++, i += 4) {
                const left = x >= R ? -R * 4 : 0, right = x < W - R ? R * 4 : 0;
                // Cheap lens: red and blue drift apart towards the sides
                const drift = x < W * 0.25 ? 4 : x > W * 0.75 ? -4 : 0;
                for (let ch = 0; ch < 3; ch++) {
                    const p = i + ch + (ch === 0 ? drift : ch === 2 ? -drift : 0);
                    const around = (src[p + left] + src[p + right] + src[p + up] + src[p + down]) / 4;
                    const v = src[p] + (src[p] - around) * SHARPEN;
                    rgb[ch] = curve[v < 0 ? 0 : v > 255 ? 255 : v | 0];
                }
                const l = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
                const dark = 1 - l / 290;
                const speck = (Math.random() - 0.5) * NOISE * dark;
                const b = (row + (x >> 2)) * 2;
                d[i] = l + (rgb[0] - l) * SATURATION + speck + blotches[b] * NOISE * 1.3 * dark;
                d[i + 1] = l + (rgb[1] - l) * SATURATION + speck;
                d[i + 2] = l + (rgb[2] - l) * SATURATION + speck + blotches[b + 1] * NOISE * 1.6 * dark + 4; // slightly cool
            }
        }
        ctx.putImageData(image, 0, 0);
    }

    return { viewfinder, shoot };
})();
