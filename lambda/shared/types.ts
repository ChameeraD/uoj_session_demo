export enum JobStatus {
  PENDING_UPLOAD = 'PENDING_UPLOAD',
  PROCESSING = 'PROCESSING',
  EXTRACTING_TEXT = 'EXTRACTING_TEXT',
  ANALYZING = 'ANALYZING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export enum ContentCategory {
  DOCUMENT = 'DOCUMENT',
  AUDIO = 'AUDIO',
  TEXT = 'TEXT',
}

export interface JobRecord {
  jobId: string;
  userId: string;
  eventId: string;
  status: JobStatus;
  fileName: string;
  contentType: string;
  contentCategory: ContentCategory;
  objectKey: string;
  createdAt: string;
  updatedAt: string;
  summary?: string;
  insights?: string[];
  actionItems?: string[];
  sentiment?: SentimentResult;
  errorMessage?: string;
}

export interface SentimentResult {
  overall: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'MIXED';
  score: number;
  breakdown?: {
    positive: number;
    negative: number;
    neutral: number;
  };
}

export interface FeedbackAnalysis {
  summary: string;
  insights: string[];
  actionItems: string[];
  sentiment: SentimentResult;
}

export interface InitiateUploadRequest {
  fileName: string;
  contentType: string;
  eventId: string;
}

export interface InitiateUploadResponse {
  jobId: string;
  uploadUrl: string;
  objectKey: string;
}

export interface GetJobResponse {
  jobId: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  contentType: string;
  eventId: string;
}

export interface GetResultResponse {
  jobId: string;
  status: JobStatus;
  summary?: string;
  insights?: string[];
  actionItems?: string[];
  sentiment?: SentimentResult;
  errorMessage?: string;
}

export const ALLOWED_CONTENT_TYPES: Record<string, ContentCategory> = {
  'application/pdf': ContentCategory.DOCUMENT,
  'image/jpeg': ContentCategory.DOCUMENT,
  'image/png': ContentCategory.DOCUMENT,
  'image/tiff': ContentCategory.DOCUMENT,
  'audio/mpeg': ContentCategory.AUDIO,
  'audio/wav': ContentCategory.AUDIO,
  'audio/x-wav': ContentCategory.AUDIO,
  'audio/mp4': ContentCategory.AUDIO,
  'audio/x-m4a': ContentCategory.AUDIO,
  'audio/ogg': ContentCategory.AUDIO,
  'audio/flac': ContentCategory.AUDIO,
  'text/plain': ContentCategory.TEXT,
  'text/csv': ContentCategory.TEXT,
  'text/markdown': ContentCategory.TEXT,
};
