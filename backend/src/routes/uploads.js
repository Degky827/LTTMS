const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { protect, authorize } = require('../middlewares/auth');
const {
  PUBLIC_UPLOAD_DIR,
  detectFileTypeByMagicBytes,
  scanBufferForViruses,
  generateSafeRandomFilename,
  MAX_UPLOAD_BYTES
} = require('../utils/fileUploadSecurity');
const { getKycStorage } = require('../storage');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES }
});

/**
 * Public image upload (service photos / profile avatars): JPG, PNG, WebP up to 5MB
 */
router.post('/image', protect, authorize('vendor', 'admin', 'super_admin'), upload.single('image'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'No image file uploaded' });
    }

    const detected = detectFileTypeByMagicBytes(req.file.buffer);
    if (!detected || !['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid file type. Only JPG, PNG, and WebP images are allowed.'
      });
    }

    const scanResult = await scanBufferForViruses(req.file.buffer, req.file.originalname);
    if (!scanResult.clean) {
      return res.status(400).json({ success: false, message: scanResult.reason || 'File failed security scan' });
    }

    const filename = generateSafeRandomFilename(detected.ext);
    await fs.promises.writeFile(path.join(PUBLIC_UPLOAD_DIR, filename), req.file.buffer);

    return res.status(201).json({
      success: true,
      data: {
        filename,
        url: `/uploads/${filename}`,
        mimeType: detected.mime,
        fileSize: req.file.size
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

/**
 * Private KYC document upload: PDF, JPG, PNG only (magic-byte validated), stored outside web root
 */
router.post('/kyc', protect, upload.single('document'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'No document file uploaded' });
    }

    const detected = detectFileTypeByMagicBytes(req.file.buffer);
    if (!detected || !['application/pdf', 'image/jpeg', 'image/png'].includes(detected.mime)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid KYC document format. Only PDF, JPG, and PNG files are allowed.'
      });
    }

    const scanResult = await scanBufferForViruses(req.file.buffer, req.file.originalname);
    if (!scanResult.clean) {
      return res.status(400).json({ success: false, message: scanResult.reason || 'Document failed security scan' });
    }

    const filename = generateSafeRandomFilename(detected.ext);
    const kycStorage = getKycStorage();
    await kycStorage.put(filename, req.file.buffer, { contentType: detected.mime });

    return res.status(201).json({
      success: true,
      data: {
        filename,
        url: `kyc://${filename}`,
        mimeType: detected.mime,
        fileSize: req.file.size
      }
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
