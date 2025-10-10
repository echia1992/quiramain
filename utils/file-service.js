// utils/file-service.js
import { writeFile, unlink } from "fs/promises";
import path from "path";
import { ensureTmpDir } from "./email-service";

// File validation constants
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"];

// Magic bytes for file type verification
const FILE_SIGNATURES = {
  pdf: [0x25, 0x50, 0x44, 0x46], // %PDF
  doc: [0xd0, 0xcf, 0x11, 0xe0], // DOC
  docx: [0x50, 0x4b, 0x03, 0x04], // DOCX (ZIP format)
};

/**
 * Verify file signature matches the declared MIME type
 */
async function verifyFileSignature(buffer, expectedType) {
  const bytes = new Uint8Array(buffer.slice(0, 4));

  if (expectedType.includes("pdf")) {
    return FILE_SIGNATURES.pdf.every((byte, i) => bytes[i] === byte);
  }

  if (expectedType.includes("msword")) {
    return FILE_SIGNATURES.doc.every((byte, i) => bytes[i] === byte);
  }

  if (expectedType.includes("openxmlformats")) {
    return FILE_SIGNATURES.docx.every((byte, i) => bytes[i] === byte);
  }

  return false;
}

/**
 * Sanitize filename to prevent directory traversal
 */
function sanitizeFilename(filename) {
  // Remove any path components
  const basename = path.basename(filename);

  // Remove any non-alphanumeric characters except dots, hyphens, and underscores
  const sanitized = basename.replace(/[^a-zA-Z0-9._-]/g, "_");

  // Ensure filename doesn't start with a dot
  return sanitized.startsWith(".") ? "file" + sanitized : sanitized;
}

/**
 * Generate a unique filename with timestamp
 */
function generateUniqueFilename(originalName) {
  const sanitized = sanitizeFilename(originalName);
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8);
  const ext = path.extname(sanitized);
  const name = path.basename(sanitized, ext);

  return `${name}_${timestamp}_${random}${ext}`;
}

/**
 * Scan file content for suspicious patterns
 */
async function scanFileContent(buffer) {
  const textContent = buffer.toString("utf8", 0, Math.min(buffer.length, 1024));

  // Check for script tags or suspicious content
  const suspiciousPatterns = [
    /<script/i,
    /javascript:/i,
    /on\w+\s*=/i, // Event handlers
    /<iframe/i,
    /<object/i,
    /<embed/i,
  ];

  for (const pattern of suspiciousPatterns) {
    if (pattern.test(textContent)) {
      return {
        safe: false,
        reason: "File contains suspicious content",
      };
    }
  }

  return { safe: true };
}

/**
 * Handle file upload with comprehensive security checks
 */
export async function handleFileUpload(file, type = "cv") {
  try {
    // Check if file exists
    if (!file) {
      return {
        success: false,
        message: "No file provided",
      };
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      return {
        success: false,
        message: `File size exceeds ${MAX_FILE_SIZE / (1024 * 1024)}MB limit`,
      };
    }

    // Validate MIME type
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return {
        success: false,
        message: "Invalid file type. Only PDF and Word documents are allowed",
      };
    }

    // Validate file extension
    const fileExt = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(fileExt)) {
      return {
        success: false,
        message: "Invalid file extension",
      };
    }

    // Get file buffer
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Verify file signature matches declared type
    const signatureValid = await verifyFileSignature(buffer, file.type);
    if (!signatureValid) {
      return {
        success: false,
        message:
          "File signature does not match declared type. Possible file spoofing attempt.",
      };
    }

    // Scan file content for suspicious patterns
    const contentScan = await scanFileContent(buffer);
    if (!contentScan.safe) {
      return {
        success: false,
        message: contentScan.reason,
      };
    }

    // Ensure tmp directory exists
    const tmpDir = await ensureTmpDir();

    // Generate unique filename
    const uniqueFilename = generateUniqueFilename(file.name);
    const filePath = path.join(tmpDir, uniqueFilename);

    // Write file to disk
    await writeFile(filePath, buffer);

    return {
      success: true,
      filePath,
      fileName: uniqueFilename,
      originalName: file.name,
      size: file.size,
    };
  } catch (error) {
    console.error("File upload error:", error);
    return {
      success: false,
      message: "Failed to process file upload",
    };
  }
}

/**
 * Clean up uploaded file
 */
export async function cleanupFile(filePath) {
  try {
    if (filePath) {
      await unlink(filePath);
      console.log(`Cleaned up file: ${filePath}`);
    }
  } catch (error) {
    // File might already be deleted or doesn't exist
    console.error("File cleanup error:", error.message);
  }
}

// // utils/file-service.js
// import { writeFile, unlink } from "fs/promises";
// import path from "path";
// import { ensureTmpDir } from "./email-service";

// // Handle file uploads
// export async function handleFileUpload(file, fileType = "document") {
//   if (!file || !(file instanceof Blob)) {
//     return { success: false, message: "No valid file provided" };
//   }

//   try {
//     // Check file size (10MB limit)
//     if (file.size > 10 * 1024 * 1024) {
//       return { success: false, message: "File size exceeds 10MB limit" };
//     }

//     // Validate file type based on context
//     if (fileType === "cv") {
//       const validTypes = [
//         "application/pdf",
//         "application/msword",
//         "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
//       ];

//       if (!validTypes.includes(file.type)) {
//         return {
//           success: false,
//           message: "Please upload a PDF or Word document",
//         };
//       }
//     }

//     // Process and save the file
//     const bytes = await file.arrayBuffer();
//     const buffer = Buffer.from(bytes);
//     const uniqueFilename = `${Date.now()}-${file.name}`;
//     const tmpDir = await ensureTmpDir();
//     const filePath = path.join(tmpDir, uniqueFilename);

//     await writeFile(filePath, buffer);

//     return {
//       success: true,
//       filePath,
//       fileName: file.name,
//       mimeType: file.type,
//     };
//   } catch (error) {
//     console.error("File upload error:", error);
//     return { success: false, message: error.message };
//   }
// }

// // Clean up uploaded files
// export async function cleanupFile(filePath) {
//   if (!filePath) return;

//   try {
//     await unlink(filePath);
//     console.log("File cleaned up:", filePath);
//   } catch (error) {
//     console.error("File cleanup error:", error);
//   }
// }
