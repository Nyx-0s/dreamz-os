import { describe, it, expect } from 'vitest';
import { isSameOriginRequest } from './csrf';

describe('csrf same-origin guard', () => {
  it('allows same-host origin', () => {
    const req = new Request('http://localhost/api/x', { headers: { origin: 'http://localhost:3000', host: 'localhost:3000' } });
    expect(isSameOriginRequest(req)).toBe(true);
  });
  it('blocks cross-origin', () => {
    const req = new Request('http://localhost/api/x', { headers: { origin: 'https://evil.example', host: 'localhost:3000' } });
    expect(isSameOriginRequest(req)).toBe(false);
  });
  it('allows missing origin (non-browser)', () => {
    const req = new Request('http://localhost/api/x', { headers: { host: 'localhost:3000' } });
    expect(isSameOriginRequest(req)).toBe(true);
  });
});
