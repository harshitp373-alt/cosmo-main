import type { Paper } from "../types";
import { apiPost } from "./http";

export interface AskSource { n: number; paper: Paper; relevance: number }
export interface AskResponse {
  question: string;
  interpretation: string[];
  status: "answered" | "insufficient_evidence" | "provider_unavailable" | "error";
  answer: string;
  cited: number[];
  sources: AskSource[];
  grounding: { sentences: number; cited_sentences: number; invalid_citations: number[] };
  provider: string;
}

export const askQuestion = (question: string, paperId?: string) =>
  apiPost<AskResponse>("/ask", { question, paper_id: paperId ?? null });

export interface PaperComparison { answer: string; cited: number[]; sources: { citation: number; paper_id: string; title: string }[]; provider: string }
export const comparePapers = (paperIds: string[]) =>
  apiPost<PaperComparison>("/compare", { paper_ids: paperIds });
