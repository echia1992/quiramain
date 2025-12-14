// utils/validation.js
import validator from "validator";

// Store for tracking failed attempts (in production, use Redis or database)
const failedAttempts = new Map();
const blockedIPs = new Set();

// Common spam patterns
const SPAM_PATTERNS = [
  /\b(viagra|cialis|casino|lottery|prize)\b/gi,
  /https?:\/\/.*\.tk\b/gi, // .tk domains often used for spam
  /\b\d{10,}\b/g, // Long number sequences
  /<script/gi,
  /javascript:/gi,
];

// Disposable email domains
const DISPOSABLE_DOMAINS = [
  "tempmail.com",
  "guerrillamail.com",
  "10minutemail.com",
  "mailinator.com",
  "throwaway.email",
  "temp-mail.org",
  "yopmail.com",
  "maildrop.cc",
  "trashmail.com",
];

// Track submission timing
const submissionTimes = new Map();

export function sanitizeInput(input) {
  if (!input) return "";

  // Remove any HTML/script tags
  let sanitized = input.replace(/<[^>]*>/g, "");

  // Remove excessive whitespace
  sanitized = sanitized.replace(/\s+/g, " ").trim();

  // Limit length
  return sanitized.slice(0, 5000);
}

export function validateContactForm(data) {
  const errors = [];
  let spamScore = 0;
  let suspicious = false;

  // Name validation
  if (!data.name || data.name.trim().length < 2) {
    errors.push("Name must be at least 2 characters");
  }

  // Check for random character patterns in name
  if (data.name && /^[A-Z][a-z]{20,}$/.test(data.name)) {
    spamScore += 15;
    suspicious = true;
  }

  // Email validation
  if (!data.email || !validator.isEmail(data.email)) {
    errors.push("Invalid email address");
  }

  // Check disposable email
  const emailDomain = data.email?.split("@")[1]?.toLowerCase();
  if (DISPOSABLE_DOMAINS.includes(emailDomain)) {
    errors.push("Please use a valid business or personal email");
    spamScore += 20;
  }

  // Message validation
  if (!data.message || data.message.trim().length < 10) {
    errors.push("Message must be at least 10 characters");
  }

  // Check for random character patterns in message
  if (data.message && /^[A-Z][a-z]{15,}$/.test(data.message.trim())) {
    spamScore += 20;
    suspicious = true;
  }

  // Check spam patterns
  SPAM_PATTERNS.forEach((pattern) => {
    if (pattern.test(data.message) || pattern.test(data.name)) {
      spamScore += 10;
    }
  });

  // Check for excessive URLs
  const urlCount = (data.message.match(/https?:\/\//gi) || []).length;
  if (urlCount > 2) {
    spamScore += urlCount * 5;
    suspicious = true;
  }

  // Check for keyboard mashing patterns
  if (hasKeyboardMashing(data.name) || hasKeyboardMashing(data.message)) {
    spamScore += 15;
    suspicious = true;
  }

  return {
    valid: errors.length === 0,
    errors,
    spamScore,
    suspicious,
  };
}

export function validateCareerForm(data) {
  const errors = [];
  let spamScore = 0;
  let suspicious = false;

  // Name validation
  if (!data.fullName || data.fullName.trim().length < 2) {
    errors.push("Full name must be at least 2 characters");
  }

  // Check for random patterns
  if (data.fullName && /^[A-Z][a-z]{20,}$/.test(data.fullName)) {
    spamScore += 15;
    suspicious = true;
  }

  // Email validation
  if (!data.email || !validator.isEmail(data.email)) {
    errors.push("Invalid email address");
  }

  const emailDomain = data.email?.split("@")[1]?.toLowerCase();
  if (DISPOSABLE_DOMAINS.includes(emailDomain)) {
    errors.push("Please use a valid business or personal email");
    spamScore += 20;
  }

  // Phone validation (if provided)
  if (
    data.phone &&
    !validator.isMobilePhone(data.phone, "any", { strictMode: false })
  ) {
    errors.push("Invalid phone number");
  }

  // Role validation
  if (!data.role) {
    errors.push("Please select a position");
  }

  // Check for keyboard mashing
  if (hasKeyboardMashing(data.fullName) || hasKeyboardMashing(data.message)) {
    spamScore += 15;
    suspicious = true;
  }

  return {
    valid: errors.length === 0,
    errors,
    spamScore,
    suspicious,
  };
}

// Check for keyboard mashing patterns
function hasKeyboardMashing(text) {
  if (!text) return false;

  // Check for repeated characters
  if (/(.)\1{4,}/g.test(text)) return true;

  // Check for sequential keyboard patterns
  const keyboardPatterns = ["qwerty", "asdfgh", "zxcvbn", "123456", "abcdef"];

  const lowerText = text.toLowerCase();
  return keyboardPatterns.some((pattern) => lowerText.includes(pattern));
}

// Time-based validation
export function validateSubmissionTiming(identifier, minSeconds = 3) {
  const now = Date.now();
  const lastSubmission = submissionTimes.get(identifier);

  if (lastSubmission) {
    const timeDiff = (now - lastSubmission) / 1000;

    // If submitted too quickly, likely a bot
    if (timeDiff < minSeconds) {
      return {
        valid: false,
        reason: "Form submitted too quickly",
        timeTaken: timeDiff,
      };
    }
  }

  submissionTimes.set(identifier, now);

  // Clean up old entries (older than 1 hour)
  if (submissionTimes.size > 1000) {
    const oneHourAgo = now - 60 * 60 * 1000;
    for (const [key, time] of submissionTimes.entries()) {
      if (time < oneHourAgo) {
        submissionTimes.delete(key);
      }
    }
  }

  return { valid: true };
}

// IP reputation check
export function checkIPReputation(ip) {
  if (blockedIPs.has(ip)) {
    return { allowed: false, reason: "IP blocked due to suspicious activity" };
  }

  const attempts = failedAttempts.get(ip) || {
    count: 0,
    firstAttempt: Date.now(),
  };

  // Block if more than 5 failed attempts in 1 hour
  const oneHour = 60 * 60 * 1000;
  if (attempts.count > 5 && Date.now() - attempts.firstAttempt < oneHour) {
    blockedIPs.add(ip);
    return { allowed: false, reason: "Too many failed attempts" };
  }

  return { allowed: true };
}

// Record failed attempt
export function recordFailedAttempt(ip, reason) {
  const attempts = failedAttempts.get(ip) || {
    count: 0,
    firstAttempt: Date.now(),
  };
  attempts.count++;
  attempts.lastReason = reason;
  failedAttempts.set(ip, attempts);

  // Clean up old entries
  if (failedAttempts.size > 1000) {
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    for (const [key, value] of failedAttempts.entries()) {
      if (value.firstAttempt < oneHourAgo) {
        failedAttempts.delete(key);
      }
    }
  }
}

// Additional entropy check - detects random-looking strings
export function checkStringEntropy(str) {
  if (!str || str.length < 5) return 0;

  const charCounts = {};
  for (const char of str.toLowerCase()) {
    charCounts[char] = (charCounts[char] || 0) + 1;
  }

  let entropy = 0;
  const length = str.length;

  for (const count of Object.values(charCounts)) {
    const probability = count / length;
    entropy -= probability * Math.log2(probability);
  }

  // High entropy (> 4.5) suggests random characters
  return entropy;
}

// // utils/validation.js

// /**
//  * Email validation and security utilities
//  */

// // Disposable email domains list (common ones)
// const DISPOSABLE_DOMAINS = [
//   "tempmail.com",
//   "guerrillamail.com",
//   "10minutemail.com",
//   "throwaway.email",
//   "mailinator.com",
//   "maildrop.cc",
//   "yopmail.com",
//   "temp-mail.org",
//   "getnada.com",
//   "trashmail.com",
//   "fakeinbox.com",
//   "dispostable.com",
// ];

// // Suspicious patterns in text content
// const SUSPICIOUS_PATTERNS = [
//   /bitcoin|crypto|investment|trading/gi,
//   /viagra|cialis|pharmacy/gi,
//   /click here|download now/gi,
//   /\$\d+,?\d*\s*(million|thousand|k)/gi,
//   /casino|lottery|prize/gi,
//   /(http|https):\/\/[^\s]+/g, // Multiple URLs
// ];

// // Character repetition pattern (e.g., "aaaaaa")
// const EXCESSIVE_REPETITION = /(.)\1{5,}/;

// /**
//  * Validate email format and check against disposable domains
//  */
// export function validateEmail(email) {
//   const errors = [];

//   if (!email || typeof email !== "string") {
//     return { valid: false, errors: ["Email is required"] };
//   }

//   // Basic email format validation
//   const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
//   if (!emailRegex.test(email)) {
//     errors.push("Invalid email format");
//   }

//   // Check for disposable email domains
//   const domain = email.split("@")[1]?.toLowerCase();
//   if (domain && DISPOSABLE_DOMAINS.includes(domain)) {
//     errors.push("Disposable email addresses are not allowed");
//   }

//   // Check for suspicious patterns
//   if (email.length > 254) {
//     errors.push("Email address is too long");
//   }

//   // Check for multiple @ symbols
//   if ((email.match(/@/g) || []).length > 1) {
//     errors.push("Invalid email format");
//   }

//   return {
//     valid: errors.length === 0,
//     errors,
//   };
// }

// /**
//  * Validate text content for spam patterns
//  */
// export function validateTextContent(text, fieldName = "Text") {
//   const errors = [];

//   if (!text || typeof text !== "string") {
//     return { valid: true, errors: [], score: 0 };
//   }

//   let spamScore = 0;

//   // Check for excessive length
//   if (text.length > 5000) {
//     errors.push(`${fieldName} is too long`);
//     spamScore += 20;
//   }

//   // Check for suspicious patterns
//   SUSPICIOUS_PATTERNS.forEach((pattern) => {
//     const matches = text.match(pattern);
//     if (matches) {
//       spamScore += matches.length * 10;
//     }
//   });

//   // Check for excessive character repetition
//   if (EXCESSIVE_REPETITION.test(text)) {
//     errors.push(`${fieldName} contains suspicious character patterns`);
//     spamScore += 15;
//   }

//   // Check for excessive URLs
//   const urlMatches = text.match(/(http|https):\/\/[^\s]+/g) || [];
//   if (urlMatches.length > 3) {
//     errors.push(`${fieldName} contains too many URLs`);
//     spamScore += 25;
//   }

//   // Check for excessive uppercase
//   const uppercaseRatio = (text.match(/[A-Z]/g) || []).length / text.length;
//   if (uppercaseRatio > 0.5 && text.length > 20) {
//     errors.push(`${fieldName} contains excessive uppercase letters`);
//     spamScore += 10;
//   }

//   // Check for random-looking strings
//   if (
//     text.length > 10 &&
//     /^[a-zA-Z]{10,}$/.test(text) &&
//     !/[aeiou]{2}/i.test(text)
//   ) {
//     errors.push(`${fieldName} appears to be random characters`);
//     spamScore += 20;
//   }

//   return {
//     valid: spamScore < 30, // Threshold for rejection
//     errors,
//     score: spamScore,
//     suspicious: spamScore >= 20 && spamScore < 30,
//   };
// }

// /**
//  * Validate contact form data
//  */
// export function validateContactForm(data) {
//   const errors = {};
//   let totalSpamScore = 0;

//   // Validate email
//   const emailValidation = validateEmail(data.email);
//   if (!emailValidation.valid) {
//     errors.email = emailValidation.errors;
//   }

//   // Validate name
//   if (!data.name || data.name.trim().length < 2) {
//     errors.name = ["Name must be at least 2 characters"];
//   } else {
//     const nameValidation = validateTextContent(data.name, "Name");
//     if (!nameValidation.valid) {
//       errors.name = nameValidation.errors;
//     }
//     totalSpamScore += nameValidation.score;
//   }

//   // Validate company (optional but check if provided)
//   if (data.company) {
//     const companyValidation = validateTextContent(data.company, "Company");
//     if (!companyValidation.valid) {
//       errors.company = companyValidation.errors;
//     }
//     totalSpamScore += companyValidation.score;
//   }

//   // Validate message
//   if (!data.message || data.message.trim().length < 10) {
//     errors.message = ["Message must be at least 10 characters"];
//   } else {
//     const messageValidation = validateTextContent(data.message, "Message");
//     if (!messageValidation.valid) {
//       errors.message = messageValidation.errors;
//     }
//     totalSpamScore += messageValidation.score;
//   }

//   return {
//     valid: Object.keys(errors).length === 0,
//     errors,
//     spamScore: totalSpamScore,
//     suspicious: totalSpamScore >= 20,
//   };
// }

// /**
//  * Validate career form data
//  */
// export function validateCareerForm(data) {
//   const errors = {};
//   let totalSpamScore = 0;

//   // Validate email
//   const emailValidation = validateEmail(data.email);
//   if (!emailValidation.valid) {
//     errors.email = emailValidation.errors;
//   }

//   // Validate full name
//   if (!data.fullName || data.fullName.trim().length < 2) {
//     errors.fullName = ["Full name must be at least 2 characters"];
//   } else {
//     const nameValidation = validateTextContent(data.fullName, "Full name");
//     if (!nameValidation.valid) {
//       errors.fullName = nameValidation.errors;
//     }
//     totalSpamScore += nameValidation.score;
//   }

//   // Validate phone (if provided)
//   if (data.phone) {
//     const phoneRegex = /^[+]?[\d\s\-()]+$/;
//     if (!phoneRegex.test(data.phone)) {
//       errors.phone = ["Invalid phone number format"];
//     }
//   }

//   // Validate role
//   if (!data.role) {
//     errors.role = ["Please select a position"];
//   }

//   // Validate message (if provided)
//   if (data.message) {
//     const messageValidation = validateTextContent(data.message, "Message");
//     if (!messageValidation.valid) {
//       errors.message = messageValidation.errors;
//     }
//     totalSpamScore += messageValidation.score;
//   }

//   return {
//     valid: Object.keys(errors).length === 0,
//     errors,
//     spamScore: totalSpamScore,
//     suspicious: totalSpamScore >= 20,
//   };
// }

// /**
//  * Sanitize text input
//  */
// export function sanitizeInput(text) {
//   if (!text || typeof text !== "string") return "";

//   return text
//     .trim()
//     .replace(/[<>]/g, "") // Remove potential HTML tags
//     .substring(0, 5000); // Limit length
// }

// /**
//  * Check if IP is in blocklist
//  */
// const blockedIPs = new Set();
// const ipAttempts = new Map(); // IP -> { count, firstAttempt, lastAttempt }

// export function checkIPReputation(ip) {
//   // Check if IP is blocked
//   if (blockedIPs.has(ip)) {
//     return {
//       allowed: false,
//       reason: "IP address is blocked due to previous violations",
//     };
//   }

//   // Check attempt frequency
//   const now = Date.now();
//   const attempts = ipAttempts.get(ip) || {
//     count: 0,
//     firstAttempt: now,
//     lastAttempt: now,
//   };

//   // Clean up old attempts (older than 1 hour)
//   if (now - attempts.firstAttempt > 60 * 60 * 1000) {
//     attempts.count = 0;
//     attempts.firstAttempt = now;
//   }

//   attempts.count++;
//   attempts.lastAttempt = now;
//   ipAttempts.set(ip, attempts);

//   // Block if too many attempts in short time (10 in 1 hour)
//   if (attempts.count > 10) {
//     blockedIPs.add(ip);
//     return {
//       allowed: false,
//       reason: "Too many submissions from this IP address",
//     };
//   }

//   return { allowed: true };
// }

// /**
//  * Record failed validation attempt
//  */
// export function recordFailedAttempt(ip, reason) {
//   const now = Date.now();
//   const attempts = ipAttempts.get(ip) || {
//     count: 0,
//     firstAttempt: now,
//     lastAttempt: now,
//     failures: 0,
//   };

//   attempts.failures = (attempts.failures || 0) + 1;
//   attempts.lastAttempt = now;

//   // Block after 3 failed validations
//   if (attempts.failures >= 3) {
//     blockedIPs.add(ip);
//   }

//   ipAttempts.set(ip, attempts);
// }

// /**
//  * Get blocklist for persistence (you can save this to a database)
//  */
// export function getBlockedIPs() {
//   return Array.from(blockedIPs);
// }
