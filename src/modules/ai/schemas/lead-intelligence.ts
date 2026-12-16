import { z } from 'zod';

export const LeadIntelligenceRequestSchema = z.object({
  leadId: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(200).optional(),
  vertical: z.string().optional(),
  includeConverted: z.boolean().optional(),
});

export type LeadIntelligenceRequest = z.infer<typeof LeadIntelligenceRequestSchema>;

export type LeadScoreResult = {
  leadId: string;
  score: number; // 0-100
  conversionProbability: number; // 0-1
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  recommendedNextAction: string;
  reasons: string[];
  model: { name: string; version: string; type: 'deterministic-baseline' | 'ml' };
};
