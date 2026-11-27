const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parsePilotInvitedEmails(value: string | undefined): ReadonlySet<string> {
  const entries = (value ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

  if (entries.some((email) => !EMAIL_PATTERN.test(email))) {
    throw new TypeError('PILOT_INVITED_EMAILS contains an invalid email address.');
  }

  return new Set(entries);
}

export function isPilotEmailInvited(email: string, invitedEmails: ReadonlySet<string>): boolean {
  return invitedEmails.has(email.trim().toLowerCase());
}

export function isValidEmailAddress(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}
