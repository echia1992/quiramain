// utils/validation.js

/**
 * Email validation and security utilities
 */

// Disposable email domains list (common ones)
const DISPOSABLE_DOMAINS = [
  "tempmail.com",
  "guerrillamail.com",
  "10minutemail.com",
  "throwaway.email",
  "mailinator.com",
  "maildrop.cc",
  "yopmail.com",
  "temp-mail.org",
  "getnada.com",
  "trashmail.com",
  "fakeinbox.com",
  "dispostable.com",
];

// Suspicious patterns in text content
const SUSPICIOUS_PATTERNS = [
  /bitcoin|crypto|investment|trading/gi,
  /viagra|cialis|pharmacy/gi,
  /click here|download now/gi,
  /\$\d+,?\d*\s*(million|thousand|k)/gi,
  /casino|lottery|prize/gi,
  /(http|https):\/\/[^\s]+/g, // Multiple URLs
];

// Character repetition pattern (e.g., "aaaaaa")
const EXCESSIVE_REPETITION = /(.)\1{5,}/;

/**
 * Validate email format and check against disposable domains
 */
export function validateEmail(email) {
  const errors = [];

  if (!email || typeof email !== "string") {
    return { valid: false, errors: ["Email is required"] };
  }

  // Basic email format validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    errors.push("Invalid email format");
  }

  // Check for disposable email domains
  const domain = email.split("@")[1]?.toLowerCase();
  if (domain && DISPOSABLE_DOMAINS.includes(domain)) {
    errors.push("Disposable email addresses are not allowed");
  }

  // Check for suspicious patterns
  if (email.length > 254) {
    errors.push("Email address is too long");
  }

  // Check for multiple @ symbols
  if ((email.match(/@/g) || []).length > 1) {
    errors.push("Invalid email format");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validate text content for spam patterns
 */
export function validateTextContent(text, fieldName = "Text") {
  const errors = [];

  if (!text || typeof text !== "string") {
    return { valid: true, errors: [], score: 0 };
  }

  let spamScore = 0;

  // Check for excessive length
  if (text.length > 5000) {
    errors.push(`${fieldName} is too long`);
    spamScore += 20;
  }

  // Check for suspicious patterns
  SUSPICIOUS_PATTERNS.forEach((pattern) => {
    const matches = text.match(pattern);
    if (matches) {
      spamScore += matches.length * 10;
    }
  });

  // Check for excessive character repetition
  if (EXCESSIVE_REPETITION.test(text)) {
    errors.push(`${fieldName} contains suspicious character patterns`);
    spamScore += 15;
  }

  // Check for excessive URLs
  const urlMatches = text.match(/(http|https):\/\/[^\s]+/g) || [];
  if (urlMatches.length > 3) {
    errors.push(`${fieldName} contains too many URLs`);
    spamScore += 25;
  }

  // Check for excessive uppercase
  const uppercaseRatio = (text.match(/[A-Z]/g) || []).length / text.length;
  if (uppercaseRatio > 0.5 && text.length > 20) {
    errors.push(`${fieldName} contains excessive uppercase letters`);
    spamScore += 10;
  }

  // Check for random-looking strings
  if (
    text.length > 10 &&
    /^[a-zA-Z]{10,}$/.test(text) &&
    !/[aeiou]{2}/i.test(text)
  ) {
    errors.push(`${fieldName} appears to be random characters`);
    spamScore += 20;
  }

  return {
    valid: spamScore < 30, // Threshold for rejection
    errors,
    score: spamScore,
    suspicious: spamScore >= 20 && spamScore < 30,
  };
}

/**
 * Validate contact form data
 */
export function validateContactForm(data) {
  const errors = {};
  let totalSpamScore = 0;

  // Validate email
  const emailValidation = validateEmail(data.email);
  if (!emailValidation.valid) {
    errors.email = emailValidation.errors;
  }

  // Validate name
  if (!data.name || data.name.trim().length < 2) {
    errors.name = ["Name must be at least 2 characters"];
  } else {
    const nameValidation = validateTextContent(data.name, "Name");
    if (!nameValidation.valid) {
      errors.name = nameValidation.errors;
    }
    totalSpamScore += nameValidation.score;
  }

  // Validate company (optional but check if provided)
  if (data.company) {
    const companyValidation = validateTextContent(data.company, "Company");
    if (!companyValidation.valid) {
      errors.company = companyValidation.errors;
    }
    totalSpamScore += companyValidation.score;
  }

  // Validate message
  if (!data.message || data.message.trim().length < 10) {
    errors.message = ["Message must be at least 10 characters"];
  } else {
    const messageValidation = validateTextContent(data.message, "Message");
    if (!messageValidation.valid) {
      errors.message = messageValidation.errors;
    }
    totalSpamScore += messageValidation.score;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    spamScore: totalSpamScore,
    suspicious: totalSpamScore >= 20,
  };
}

/**
 * Validate career form data
 */
export function validateCareerForm(data) {
  const errors = {};
  let totalSpamScore = 0;

  // Validate email
  const emailValidation = validateEmail(data.email);
  if (!emailValidation.valid) {
    errors.email = emailValidation.errors;
  }

  // Validate full name
  if (!data.fullName || data.fullName.trim().length < 2) {
    errors.fullName = ["Full name must be at least 2 characters"];
  } else {
    const nameValidation = validateTextContent(data.fullName, "Full name");
    if (!nameValidation.valid) {
      errors.fullName = nameValidation.errors;
    }
    totalSpamScore += nameValidation.score;
  }

  // Validate phone (if provided)
  if (data.phone) {
    const phoneRegex = /^[+]?[\d\s\-()]+$/;
    if (!phoneRegex.test(data.phone)) {
      errors.phone = ["Invalid phone number format"];
    }
  }

  // Validate role
  if (!data.role) {
    errors.role = ["Please select a position"];
  }

  // Validate message (if provided)
  if (data.message) {
    const messageValidation = validateTextContent(data.message, "Message");
    if (!messageValidation.valid) {
      errors.message = messageValidation.errors;
    }
    totalSpamScore += messageValidation.score;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    spamScore: totalSpamScore,
    suspicious: totalSpamScore >= 20,
  };
}

/**
 * Sanitize text input
 */
export function sanitizeInput(text) {
  if (!text || typeof text !== "string") return "";

  return text
    .trim()
    .replace(/[<>]/g, "") // Remove potential HTML tags
    .substring(0, 5000); // Limit length
}

/**
 * Check if IP is in blocklist
 */
const blockedIPs = new Set();
const ipAttempts = new Map(); // IP -> { count, firstAttempt, lastAttempt }

export function checkIPReputation(ip) {
  // Check if IP is blocked
  if (blockedIPs.has(ip)) {
    return {
      allowed: false,
      reason: "IP address is blocked due to previous violations",
    };
  }

  // Check attempt frequency
  const now = Date.now();
  const attempts = ipAttempts.get(ip) || {
    count: 0,
    firstAttempt: now,
    lastAttempt: now,
  };

  // Clean up old attempts (older than 1 hour)
  if (now - attempts.firstAttempt > 60 * 60 * 1000) {
    attempts.count = 0;
    attempts.firstAttempt = now;
  }

  attempts.count++;
  attempts.lastAttempt = now;
  ipAttempts.set(ip, attempts);

  // Block if too many attempts in short time (10 in 1 hour)
  if (attempts.count > 10) {
    blockedIPs.add(ip);
    return {
      allowed: false,
      reason: "Too many submissions from this IP address",
    };
  }

  return { allowed: true };
}

/**
 * Record failed validation attempt
 */
export function recordFailedAttempt(ip, reason) {
  const now = Date.now();
  const attempts = ipAttempts.get(ip) || {
    count: 0,
    firstAttempt: now,
    lastAttempt: now,
    failures: 0,
  };

  attempts.failures = (attempts.failures || 0) + 1;
  attempts.lastAttempt = now;

  // Block after 3 failed validations
  if (attempts.failures >= 3) {
    blockedIPs.add(ip);
  }

  ipAttempts.set(ip, attempts);
}

/**
 * Get blocklist for persistence (you can save this to a database)
 */
export function getBlockedIPs() {
  return Array.from(blockedIPs);
}
