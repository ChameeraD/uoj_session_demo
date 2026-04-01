import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { FeedbackAnalysis, SentimentResult } from './types';

const bedrockClient = new BedrockRuntimeClient({});

const FEEDBACK_ANALYSIS_PROMPT = `You are an expert event feedback analyst. Analyze the following feedback text from an event and provide a structured analysis.

<context>
Event ID: {eventId}
Content source: {contentSource}
</context>

<feedback>
{feedbackText}
</feedback>

Analyze this feedback and respond with ONLY a valid JSON object (no markdown fences, no explanation outside the JSON) with the following structure:

{
  "summary": "A concise 2-4 sentence summary of the overall feedback. Capture the main themes, tone, and key points raised by participants.",
  "insights": [
    "Each insight should be a specific, actionable observation drawn from the feedback.",
    "Focus on patterns, recurring themes, notable outliers, and implicit needs.",
    "Provide 3-7 insights depending on the richness of the feedback."
  ],
  "actionItems": [
    "Each action item should be a concrete, implementable recommendation.",
    "Frame as verb + object format (e.g., Increase break duration between sessions).",
    "Provide 2-5 action items, most impactful first."
  ],
  "sentiment": {
    "overall": "POSITIVE | NEGATIVE | NEUTRAL | MIXED",
    "score": 0.0,
    "breakdown": {
      "positive": 0.0,
      "negative": 0.0,
      "neutral": 0.0
    }
  }
}

Rules for sentiment scoring:
- score ranges from -1.0 (entirely negative) to 1.0 (entirely positive), 0.0 is neutral
- breakdown percentages should sum to approximately 1.0
- overall should reflect the dominant sentiment category

If the text is too short, garbled, or clearly not event feedback, still provide your best analysis but note the limitation in the summary.`;

export async function analyzeFeedback(
  text: string,
  eventId: string,
  contentSource: string,
  modelId?: string
): Promise<FeedbackAnalysis> {
  const resolvedModelId =
    modelId ??
    process.env.BEDROCK_MODEL_ID ??
    'apac.anthropic.claude-3-haiku-20240307-v1:0';

  const prompt = FEEDBACK_ANALYSIS_PROMPT
    .replace('{eventId}', eventId)
    .replace('{contentSource}', contentSource)
    .replace('{feedbackText}', text);

  const response = await bedrockClient.send(
    new InvokeModelCommand({
      modelId: resolvedModelId,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify({
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 4096,
        temperature: 0.2,
        messages: [
          {
            role: 'user',
            content: prompt,
          },
        ],
      }),
    })
  );

  const responseBody = JSON.parse(new TextDecoder().decode(response.body));
  const responseText: string = responseBody.content?.[0]?.text ?? '';

  return parseBedrockResponse(responseText);
}

function parseBedrockResponse(responseText: string): FeedbackAnalysis {
  // Strip markdown code fences if present
  let cleaned = responseText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
  }

  const parsed = JSON.parse(cleaned);

  // Validate and provide defaults
  const defaultSentiment: SentimentResult = {
    overall: 'NEUTRAL',
    score: 0,
    breakdown: { positive: 0.33, negative: 0.33, neutral: 0.34 },
  };

  return {
    summary: parsed.summary ?? 'No summary available.',
    insights: Array.isArray(parsed.insights) ? parsed.insights : [],
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
    sentiment: parsed.sentiment
      ? {
          overall: parsed.sentiment.overall ?? 'NEUTRAL',
          score: parsed.sentiment.score ?? 0,
          breakdown: parsed.sentiment.breakdown ?? defaultSentiment.breakdown,
        }
      : defaultSentiment,
  };
}
