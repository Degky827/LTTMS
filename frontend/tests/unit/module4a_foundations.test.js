const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const frontendRoot = path.resolve(__dirname, '../..');

function importTs(relPath) {
  return import(pathToFileURL(path.join(frontendRoot, relPath)).href);
}

function makeJpegWithExifOrientation(orientation) {
  // Minimal JPEG SOI + APP1 Exif header (little-endian TIFF) with tag 0x0112 = orientation
  const buf = new Uint8Array(64);
  const view = new DataView(buf.buffer);
  view.setUint16(0, 0xffd8, false); // SOI
  view.setUint16(2, 0xffe1, false); // APP1
  view.setUint16(4, 40, false); // length
  view.setUint32(6, 0x45786966, false); // "Exif"
  view.setUint16(10, 0x0000, false);
  const tiff = 12;
  view.setUint16(tiff, 0x4949, false); // Little endian "II"
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true); // IFD0 offset
  const ifd = tiff + 8;
  view.setUint16(ifd, 1, true); // 1 entry
  view.setUint16(ifd + 2, 0x0112, true); // Orientation tag
  view.setUint16(ifd + 4, 3, true); // SHORT
  view.setUint32(ifd + 6, 1, true); // count
  view.setUint16(ifd + 10, orientation, true);
  return new Blob([buf], { type: 'image/jpeg' });
}

describe('Module 4a Frontend Foundations', () => {
  it('IMAGE COMPRESSION EXIF: reads orientation 6 (90° CW) and swaps output dimensions', async () => {
    const { compressImageForUpload, readExifOrientation } = await importTs('src/lib/offline/imageCompress.ts');
    const file = makeJpegWithExifOrientation(6);
    assert.equal(readExifOrientation(await file.arrayBuffer()), 6);

    const transforms = [];
    const result = await compressImageForUpload(file, {
      loadImage: async () => ({ width: 2000, height: 1000, source: {} }),
      createCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => ({
          transform: (...args) => transforms.push(args),
          drawImage: () => {}
        }),
        toBlob: (cb) => cb(new Blob([new Uint8Array(120 * 1024)], { type: 'image/jpeg' }))
      }),
      createPreviewUrl: () => 'blob:preview-1'
    });

    assert.equal(result.orientation, 6);
    // Original 2000x1000 rotated 90 deg and scaled to maxDim=1600 -> 800x1600
    assert.equal(result.width, 800);
    assert.equal(result.height, 1600);
    assert.equal(transforms.length, 1);
    assert.equal(result.aboveTarget, false);
  });

  it('IMAGE COMPRESSION >1MB: reduces quality stepwise until <= 500 KB', async () => {
    const { compressImageForUpload } = await importTs('src/lib/offline/imageCompress.ts');
    const bigFile = new Blob([new Uint8Array(1200 * 1024)], { type: 'image/jpeg' });
    const triedQualities = [];

    const result = await compressImageForUpload(bigFile, {
      loadImage: async () => ({ width: 2400, height: 1800, source: {} }),
      createCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => ({ transform: () => {}, drawImage: () => {} }),
        toBlob: (cb, _mime, quality) => {
          triedQualities.push(quality);
          const size = quality > 0.6 ? 750 * 1024 : 380 * 1024;
          cb(new Blob([new Uint8Array(size)], { type: 'image/jpeg' }));
        }
      }),
      createPreviewUrl: () => 'blob:preview-2'
    });

    assert.deepEqual(triedQualities, [0.85, 0.72, 0.58]);
    assert.equal(result.qualityUsed, 0.58);
    assert.equal(result.aboveTarget, false);
    assert.equal(result.sizeBytes <= 500 * 1024, true);
  });

  it('IMAGE COMPRESSION PNG & DOWNSCALE: converts PNG to JPEG and shrinks dimensions when quality alone exceeds 500 KB', async () => {
    const { compressImageForUpload } = await importTs('src/lib/offline/imageCompress.ts');
    const pngFile = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
    const seenWidths = [];
    const seenMimes = [];

    const result = await compressImageForUpload(pngFile, {
      loadImage: async () => ({ width: 2400, height: 1800, source: {} }),
      createCanvas: (w, h) => {
        seenWidths.push(w);
        return {
          width: w,
          height: h,
          getContext: () => ({ transform: () => {}, drawImage: () => {} }),
          toBlob: (cb, mime) => {
            seenMimes.push(mime);
            // Only <= 1200px width fits under 500 KB
            const size = w > 1200 ? 650 * 1024 : 320 * 1024;
            cb(new Blob([new Uint8Array(size)], { type: mime }));
          }
        };
      },
      createPreviewUrl: () => 'blob:preview-png'
    });

    assert.equal(seenMimes.every((m) => m === 'image/jpeg'), true);
    assert.deepEqual(seenWidths, [1600, 1200]);
    assert.equal(result.width, 1200);
    assert.equal(result.aboveTarget, false);
  });

  it('IMAGE COMPRESSION ABOVE TARGET: flags aboveTarget=true when even minimum quality exceeds 500 KB', async () => {
    const { compressImageForUpload } = await importTs('src/lib/offline/imageCompress.ts');
    const hugeFile = new Blob([new Uint8Array(2 * 1024 * 1024)], { type: 'image/jpeg' });

    const result = await compressImageForUpload(hugeFile, {
      loadImage: async () => ({ width: 3000, height: 2000, source: {} }),
      createCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => ({ transform: () => {}, drawImage: () => {} }),
        toBlob: (cb) => cb(new Blob([new Uint8Array(620 * 1024)], { type: 'image/jpeg' }))
      }),
      createPreviewUrl: () => 'blob:preview-3'
    });

    assert.equal(result.aboveTarget, true);
    assert.equal(result.sizeBytes, 620 * 1024);
  });

  it('ETHIOPIAN DATE VECTORS: matches backend anchors (2016, 2018, Pagume 5/6)', async () => {
    const { ethiopianToGregorian, gregorianToEthiopian, formatGregorianIso } = await importTs(
      'src/lib/offline/ethiopianCalendar.ts'
    );

    assert.equal(formatGregorianIso(ethiopianToGregorian(2016, 1, 1)), '2023-09-12');
    assert.equal(formatGregorianIso(ethiopianToGregorian(2018, 1, 1)), '2025-09-11');
    assert.equal(formatGregorianIso(ethiopianToGregorian(2015, 13, 6)), '2023-09-11');
    assert.equal(gregorianToEthiopian('2023-09-12T00:00:00Z').formatted, '2016-01-01');
    assert.equal(gregorianToEthiopian('2025-09-11T00:00:00Z').formatted, '2018-01-01');
    assert.throws(() => ethiopianToGregorian(2016, 13, 6), /Invalid Ethiopian day/);
  });

  it('INDEXEDDB LOGOUT & SUBMIT: clears drafts and queued blobs on logout and submit', async () => {
    const { createKycOfflineStore, createMemoryBackend } = await importTs('src/lib/offline/kycStore.ts');
    const store = createKycOfflineStore(createMemoryBackend());
    const blob = new Blob([new Uint8Array(100)], { type: 'image/jpeg' });

    await store.saveDraft('u1', { businessName: 'Tana Boat' });
    await store.enqueueUpload('u1', { documentType: 'trade_licence', fileName: 'tl.jpg', mimeType: 'image/jpeg', blob });
    await store.clearDraftsOnSubmit('u1');
    assert.equal(await store.loadDraft('u1'), null);
    assert.equal((await store.backend.getQueueItemsByUser('u1')).length, 0);

    await store.saveDraft('u1', { businessName: 'Tana Boat 2' });
    await store.clearDraftsOnLogout();
    assert.equal(await store.loadDraft('u1'), null);
  });

  it('INDEXEDDB INACTIVITY & APP START: purges draft after inactivity timeout and on app start using lastActivity', async () => {
    const { createKycOfflineStore, createMemoryBackend } = await importTs('src/lib/offline/kycStore.ts');
    const store = createKycOfflineStore(createMemoryBackend());
    const t0 = 1_000_000;
    await store.saveDraft('u1', { businessName: 'Stale Draft' }, t0);
    const loaded = await store.loadDraft('u1', t0 + 31 * 60 * 1000, 30 * 60 * 1000);
    assert.equal(loaded, null);

    await store.saveDraft('u2', { businessName: 'Stale On Boot' }, t0);
    const purged = await store.purgeStaleOnAppStart(t0 + 31 * 60 * 1000, 30 * 60 * 1000);
    assert.equal(purged, true);
    assert.equal((await store.backend.getAllDrafts()).length, 0);
  });

  it('INDEXEDDB USER ISOLATION: switching to another user clears previous user draft', async () => {
    const { createKycOfflineStore, createMemoryBackend } = await importTs('src/lib/offline/kycStore.ts');
    const store = createKycOfflineStore(createMemoryBackend());

    await store.saveDraft('user-A', { tin: '1234567890' });
    assert.equal((await store.loadDraft('user-B')), null);
    // user-A draft was wiped when user-B became active
    assert.equal((await store.backend.getAllDrafts()).length, 0);
  });

  it('INDEXEDDB QUEUE RETRY & BLOB CLEANUP: keeps same idempotencyKey after dropped connection and deletes blob on success', async () => {
    const { createKycOfflineStore, createMemoryBackend } = await importTs('src/lib/offline/kycStore.ts');
    const store = createKycOfflineStore(createMemoryBackend());
    const blob = new Blob([new Uint8Array(256)], { type: 'image/jpeg' });

    const queued = await store.enqueueUpload('u1', {
      documentType: 'trade_licence',
      fileName: 'tl.jpg',
      mimeType: 'image/jpeg',
      blob
    });

    const seenKeys = [];
    let attempt = 0;
    const uploadFn = async (item) => {
      seenKeys.push(item.idempotencyKey);
      attempt += 1;
      if (attempt === 1) throw new Error('Connection dropped');
      return { ok: true, status: 200 };
    };

    const first = await store.processUploadQueue('u1', uploadFn);
    assert.equal(first.failed.length, 1);
    assert.equal((await store.backend.getQueueItemsByUser('u1')).length, 1);

    const second = await store.processUploadQueue('u1', uploadFn);
    assert.equal(second.uploaded.length, 1);
    assert.equal(seenKeys[0], queued.idempotencyKey);
    assert.equal(seenKeys[1], queued.idempotencyKey);
    assert.equal((await store.backend.getQueueItemsByUser('u1')).length, 0);
  });

  it('INDEXEDDB SYNC CONFLICT 409: returns conflict without overwriting server data', async () => {
    const { createKycOfflineStore, createMemoryBackend } = await importTs('src/lib/offline/kycStore.ts');
    const store = createKycOfflineStore(createMemoryBackend());
    await store.saveDraft('u1', { businessName: 'Offline Edit' });

    const res = await store.syncDraftWithServer('u1', async () => ({
      status: 409,
      data: { message: 'Already under review' }
    }));
    assert.equal(res.status, 'conflict');
  });

  it('SERVICE WORKER REAL SW.JS: simulated fetch/activate/clear events never cache /api/ or document streams', async () => {
    const swSource = fs.readFileSync(path.join(frontendRoot, 'public/sw.js'), 'utf8');
    const listeners = {};
    const deletedCaches = [];
    const openedCaches = new Map([['laketana-public-v2', new Map()]]);

    const sandbox = {
      URL,
      self: {
        location: { origin: 'https://app.laketana.et' },
        skipWaiting: () => {},
        clients: { claim: () => {} },
        addEventListener: (ev, fn) => {
          listeners[ev] = fn;
        }
      },
      caches: {
        open: async (name) => {
          if (!openedCaches.has(name)) openedCaches.set(name, new Map());
          const store = openedCaches.get(name);
          return {
            addAll: async () => {},
            put: async (req, res) => store.set(req.url, res)
          };
        },
        keys: async () => Array.from(openedCaches.keys()),
        delete: async (k) => {
          deletedCaches.push(k);
          openedCaches.delete(k);
        },
        match: async () => undefined
      },
      fetch: async () => ({ status: 200, type: 'basic', clone: () => ({ status: 200 }) })
    };
    vm.runInNewContext(swSource, sandbox);

    // 1. Activate deletes old cache v2
    let activatePromise;
    listeners.activate({ waitUntil: (p) => { activatePromise = p; } });
    await activatePromise;
    assert.equal(deletedCaches.includes('laketana-public-v2'), true);

    // 2. Fetch skips /api/, /documents/, /vendors/me, /admin, and Authorization requests
    for (const u of [
      'https://app.laketana.et/api/v1/vendors/me',
      'https://app.laketana.et/api/v1/vendors/me/documents/1/access',
      'https://app.laketana.et/vendors/me/onboarding',
      'https://app.laketana.et/admin/kyc'
    ]) {
      let responded = false;
      listeners.fetch({
        request: { url: u, method: 'GET', headers: new Map() },
        respondWith: () => { responded = true; }
      });
      assert.equal(responded, false, `sw.js must not intercept ${u}`);
    }

    // 3. Fetch intercepts and caches self-hosted font
    let fontPromise;
    listeners.fetch({
      request: { url: 'https://app.laketana.et/fonts/noto-sans-ethiopic-400.woff2', method: 'GET', headers: new Map() },
      respondWith: (p) => { fontPromise = p; }
    });
    assert.ok(fontPromise);
    await fontPromise;
    assert.equal(openedCaches.get('laketana-public-v3').has('https://app.laketana.et/fonts/noto-sans-ethiopic-400.woff2'), true);

    // 4. CLEAR_CACHES message clears all caches
    let clearPromise;
    listeners.message({ data: { type: 'CLEAR_CACHES' }, waitUntil: (p) => { clearPromise = p; } });
    await clearPromise;
    assert.equal(openedCaches.size, 0);
  });

  it('I18N & SELF-HOSTED FONT: am/en kyc keys match, WOFF2 magic bytes + OFL.txt valid, no Google Fonts CDN', () => {
    const en = JSON.parse(fs.readFileSync(path.join(frontendRoot, 'src/locales/en.json'), 'utf8'));
    const am = JSON.parse(fs.readFileSync(path.join(frontendRoot, 'src/locales/am.json'), 'utf8'));
    assert.deepEqual(Object.keys(en.kyc).sort(), Object.keys(am.kyc).sort());

    for (const fontName of ['noto-sans-ethiopic-400.woff2', 'noto-sans-ethiopic-700.woff2']) {
      const buf = fs.readFileSync(path.join(frontendRoot, 'public/fonts', fontName));
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'wOF2', `${fontName} must have WOFF2 magic bytes`);
      assert.ok(buf.length > 20_000 && buf.length < 250_000, `${fontName} size ${buf.length} out of plausible subset range`);
    }

    const ofl = fs.readFileSync(path.join(frontendRoot, 'public/fonts/OFL.txt'), 'utf8');
    assert.match(ofl, /SIL OPEN FONT LICENSE/i);
    const docSrc = fs.readFileSync(path.join(frontendRoot, 'src/pages/_document.tsx'), 'utf8');
    assert.equal(docSrc.includes('fonts.googleapis.com'), false);
    assert.equal(docSrc.includes('fonts.gstatic.com'), false);
  });
});
