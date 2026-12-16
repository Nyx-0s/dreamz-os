import { describe, it, expect } from 'vitest';
import { scoreLeadDeterministic, summarizeLeadQuality } from './lead-intelligence';

describe('lead intelligence baseline', () => {
  it('scores a qualified engaged lead as higher priority', () => {
    const result = scoreLeadDeterministic({
      id: 'l1',
      status: 'QUALIFIED',
      vertical: 'IMMIGRATION',
      interestedService: 'Canada Study Visa',
      notes: 'Interested',
      nextFollowUpAt: new Date(Date.now() + 24*60*60*1000),
      createdAt: new Date(Date.now() - 10*24*60*60*1000),
      updatedAt: new Date(),
      person: { phone: '9999999999', email: 'a@b.com', city: 'Rohtak' },
      source: { name: 'Website' },
      interactions: [{ occurredAt: new Date(), type: 'CALL', direction: 'OUTBOUND' }],
      tasks: [{ status: 'OPEN', dueAt: new Date(Date.now()+2*24*60*60*1000), priority: 'HIGH' }],
      cases: [],
    } as any);
    expect(result.score).toBeGreaterThanOrEqual(60);
    expect(result.priority).toBe('HIGH');
    expect(result.model.version).toContain('2026-12-16');
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('scores stale lost lead low', () => {
    const result = scoreLeadDeterministic({
      id: 'l2',
      status: 'LOST',
      vertical: 'ACADEMY',
      createdAt: new Date(Date.now() - 30*24*60*60*1000),
      updatedAt: new Date(Date.now() - 20*24*60*60*1000),
      person: {},
      interactions: [],
      tasks: [],
      cases: [],
    } as any);
    expect(result.score).toBeLessThan(40);
    expect(['LOW','MEDIUM']).toContain(result.priority);
  });

  it('summarizes lead quality by source', () => {
    const rows = summarizeLeadQuality([
      { id:'1', status:'CONVERTED', vertical:'IMMIGRATION', createdAt:new Date(), updatedAt:new Date(), person:{}, interactions:[], tasks:[], cases:[], source:{name:'Meta Ads'} } as any,
      { id:'2', status:'NEW', vertical:'IMMIGRATION', createdAt:new Date(), updatedAt:new Date(), person:{}, interactions:[], tasks:[], cases:[], source:{name:'Meta Ads'} } as any,
    ]);
    expect(rows[0].source).toBe('Meta Ads');
    expect(rows[0].leads).toBe(2);
    expect(rows[0].converted).toBe(1);
  });
});
