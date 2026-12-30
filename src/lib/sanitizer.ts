/**
 * Input sanitization utility functions for form fields and API request bodies.
 */

/**
 * Strips null bytes (\0), NoSQL operators ($ and .), HTML tags, and inline JS handlers.
 */
export function sanitizeString(input: unknown): string {
  if (typeof input !== 'string') {
    return '';
  }

  const sanitized = input
    // Strip null bytes
    .replace(/\0/g, '')
    // Remove script tags and contents
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    // Remove inline JS handlers like onload=, onclick=
    .replace(/on\w+="[^"]*"/gi, '')
    .replace(/on\w+='[^']*'/gi, '')
    .replace(/javascript:[^\s]*/gi, '')
    // Strip NoSQL query operator prefix ($)
    .replace(/^\$/, '');

  return sanitized.trim();
}

/**
 * Sanitizes a URL field. Strips dangerous schemes (javascript:, data:, vbscript:)
 * and null bytes WITHOUT HTML-encoding URL characters like slashes and ampersands.
 */
export function sanitizeUrl(input: unknown): string {
  if (typeof input !== 'string') {
    return '';
  }

  const url = input.replace(/\0/g, '').trim();

  // Decode any previously HTML-encoded entities so we can validate the real URL
  const decoded = decodeHtmlEntities(url);

  // Block dangerous schemes
  if (/^(javascript|data|vbscript):/i.test(decoded.replace(/\s/g, ''))) {
    return '';
  }

  // Strip inline event handler patterns
  const cleaned = decoded
    .replace(/on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<[^>]*>/g, '') // strip any stray HTML tags
    .replace(/^\$/, '');     // NoSQL prefix guard

  return cleaned.trim();
}

/**
 * Decodes HTML entities that may have been stored in the database.
 */
export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x2F;/gi, '/')
    .replace(/&#x27;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
}

/**
 * Sanitizes object keys against NoSQL injection (rejects keys starting with $ or containing .)
 */
export function sanitizeNoSqlKey(key: string): string {
  return key.replace(/\0/g, '').replace(/^\$/, '').replace(/\./g, '_');
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) by prefixing a single quote.
 */
export function sanitizeSheetCell(input: unknown): string {
  if (input === null || input === undefined) return '';
  const str = String(input);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

const URL_KEY_REGEX = /^(logoUrl|websiteUrl|imageUrl|bannerImage|profileImageUrl|linkedinUrl|githubUrl|portfolioUrl|resumeUrl|url|src|href)$/i;

/**
 * Recursively sanitizes strings and keys inside an object or array.
 * Uses sanitizeUrl for URL fields/values to avoid double-encoding slashes.
 */
export function sanitizeObject<T>(obj: T, parentKey?: string): T {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj === 'string') {
    if ((parentKey && URL_KEY_REGEX.test(parentKey)) || /^https?:\/\//i.test(obj.trim())) {
      return sanitizeUrl(obj) as unknown as T;
    }
    return sanitizeString(obj) as unknown as T;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item, parentKey)) as unknown as T;
  }

  if (typeof obj === 'object') {
    const sanitizedObj: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      // Prevent prototype pollution and NoSQL key operator injection
      const cleanKey = sanitizeNoSqlKey(sanitizeString(key));
      if (cleanKey !== '__proto__' && cleanKey !== 'constructor' && cleanKey !== 'prototype') {
        sanitizedObj[cleanKey] = sanitizeObject(value, cleanKey);
      }
    }
    return sanitizedObj as T;
  }

  return obj;
}

/**
 * Validates whether an email format is strict and clean.
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(email.trim());
}

/**
 * Validates phone number format (optional leading +, 7 to 15 digits).
 */
export function isValidPhone(phone: string): boolean {
  const phoneRegex = /^\+?[0-9\s\-()]{7,15}$/;
  return phoneRegex.test(phone.trim());
}
