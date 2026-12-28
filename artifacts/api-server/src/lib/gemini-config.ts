/**
 * Server-only access to the Gemini API credential.
 *
 * Keep the credential in Replit's secure environment secrets as GEMINI_API_KEY.
 * Do not import this module into browser code or log the returned value.
 */
export function getGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it through secure environment secrets before enabling AI features.",
    );
  }

  return apiKey;
}
