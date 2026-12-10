import multer from 'multer';
import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { extensionOf } from '../utils/files.js';

const allowed = new Set(config.uploads.allowedExtensions);

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.uploads.maxFileBytes,
    files: config.uploads.maxFiles,
    fields: 20,
    fieldSize: 128 * 1024, // room for a long content_text field
  },
  fileFilter(_req, file, cb) {
    const ext = extensionOf(file.originalname);
    if (!allowed.has(ext)) {
      return cb(
        new ApiError(
          415,
          'UNSUPPORTED_FILE_TYPE',
          `Files of type ".${ext || 'unknown'}" are not allowed. Allowed: ${[...allowed].join(', ')}`,
        ),
      );
    }
    return cb(null, true);
  },
});

/**
 * Accepts up to MAX_FILES_PER_SUBMISSION files in the multipart field `files`.
 * Passes straight through for JSON requests. After it runs, `req.files` is always an array.
 */
export const uploadFiles = (req, res, next) => {
  uploader.array('files', config.uploads.maxFiles)(req, res, (err) => {
    if (err) return next(err);
    req.files = req.files ?? [];
    return next();
  });
};
