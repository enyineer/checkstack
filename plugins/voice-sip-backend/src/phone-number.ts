/** Digits plus the characters people type between them. */
const PHONE_LIKE = /^\+?[\d\s()[\]./*#-]+$/;
const SEPARATORS = /[\s()[\]./-]/g;

/**
 * A phone number as it goes on the wire: without the spaces, slashes, brackets,
 * dots and dashes people type ("0251/12345"). Anything that is not a phone
 * number (an account name such as "john.doe") is left as it is. No country code
 * is guessed.
 */
export function cleanPhoneNumber({ number }: { number: string }): string {
  const trimmed = number.trim();
  return PHONE_LIKE.test(trimmed) && /\d/.test(trimmed)
    ? trimmed.replaceAll(SEPARATORS, "")
    : trimmed;
}
