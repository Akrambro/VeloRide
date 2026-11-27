import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPilotEmailInvited,
  isValidEmailAddress,
  parsePilotInvitedEmails,
} from './pilot-access.ts';

test('normalizes and checks the configured invite allowlist', () => {
  const invitedEmails = parsePilotInvitedEmails(' Rider@Example.com, ops@example.com ');

  assert.equal(isPilotEmailInvited(' rider@example.COM ', invitedEmails), true);
  assert.equal(isPilotEmailInvited('other@example.com', invitedEmails), false);
});

test('keeps registration closed when no pilot invite emails are configured', () => {
  assert.equal(isPilotEmailInvited('rider@example.com', parsePilotInvitedEmails(undefined)), false);
});

test('rejects malformed invite configuration and request email addresses', () => {
  assert.throws(() => parsePilotInvitedEmails('not-an-email'), /invalid email address/);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('rider@example.com'), true);
});
